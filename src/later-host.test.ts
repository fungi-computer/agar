import { expect, it } from "vitest";
import type * as z from "zod";
import { agentList, agentManage } from "./agents.js";
import { approvals } from "./approvals.js";
import { readTeamInboxNoticePage } from "./inbox.js";
import { appStorage } from "./storage.js";
import { seededAvatar } from "@fungi.computer/sprite/avatar";

// An installed App meets hosts of later releases. Each reader takes today's
// answer with a field it does not know, drops the field, and still refuses an
// answer without a field it needs.

type Answer = Readonly<Record<string, z.core.util.JSONType>>;
/** An answer as it would be without one field. */
const without = (answer: Answer, field: string): Answer =>
  Object.fromEntries(Object.entries(answer).filter(([key]) => key !== field));
const unused = () => Promise.reject(new Error("Not part of this test"));

it("lists the Agents of a later host", async () => {
  const agent = {
    agentId: "agent_a",
    name: "Oak",
    avatar: seededAvatar("agent_a"),
    hosting: "hosted" as const,
    sessionOperations: ["agent.read"],
  };
  const list = (value: Answer) =>
    agentList.schema.parse({ list: () => Promise.resolve([value]) }).list();
  expect(await list({ ...agent, later: true })).toEqual([agent]);
  await expect(list(without(agent, "name"))).rejects.toThrow();
  // An operation it does not know gives no right, and the Agent stays listed.
  const sessionOperations = ["agent.read", "agent.everything"];
  expect(await list({ ...agent, sessionOperations })).toEqual([agent]);
  // Nor does a new look hide it: it wears its own default.
  const { avatar } = agent;
  const looks: readonly Answer[] = [
    { ...avatar, hat: "tall" },
    { ...avatar, character: "robot" },
    { v: 2, model: "head.glb" },
  ];
  for (const look of looks)
    expect(await list({ ...agent, avatar: look })).toEqual([agent]);
  await expect(list({ ...agent, avatar: "robot" })).rejects.toThrow();
});

it("offers the Computers of a later host", async () => {
  const computer = { computerId: "computer_a", name: "cedar", createdAt: 1 };
  const choices = (value: Answer) =>
    agentManage.schema
      .parse({
        open: unused,
        create: unused,
        attachComputer: unused,
        computers: () => Promise.resolve([value]),
      })
      .computers();
  expect(await choices({ ...computer, later: true })).toEqual([computer]);
  await expect(choices(without(computer, "name"))).rejects.toThrow();
});

it("reads a value stored on a later host", async () => {
  const value = {
    value: { theme: "dark", later: "the App's own data stays" },
    source: "member",
    team: null,
    member: { value: "dark", revision: 1 },
    canWriteTeam: false,
  };
  const read = (answer: Answer) =>
    appStorage.schema
      .parse({
        read: () => Promise.resolve({ kind: "accepted", value: answer }),
        write: unused,
        reset: unused,
        claim: unused,
        openEvents: unused,
      })
      .read("desktop");
  expect(await read({ ...value, later: true })).toEqual(value);
  await expect(read(without(value, "source"))).rejects.toThrow();
});

it("reads the notices of a later host and never takes one kind for the other", async () => {
  const shared = {
    dispositionId: "disposition_a",
    appId: "app_0123456789abcdefghijk",
    displayName: "Notes",
    releaseIds: ["rel_0123456789abcdefghijk"],
    createdAt: 1,
  };
  const closed = {
    ...shared,
    kind: "seller-closed",
    sellerAccountId: "team_a",
    buyerAccountId: "team_b",
    sellerName: "Garden",
    requestId: "request_a",
  };
  const disposed = { ...shared, reason: "Unsafe" };
  const waiting = {
    kind: "push-waiting",
    dispositionId: "push_a",
    appId: "app_0123456789abcdefghijk",
    displayName: "Bonsai",
    repository: "garden",
    createdAt: 1,
  };
  const read = (items: readonly Answer[]) =>
    readTeamInboxNoticePage({
      baseUrl: "https://agent.invalid",
      fetch: () => Promise.resolve(Response.json({ items, next: null })),
    });
  expect(
    await read([
      { ...closed, later: true },
      { ...disposed, later: true },
      { ...waiting, later: true },
    ]),
  ).toEqual({ items: [closed, disposed, waiting], unread: 0, next: null });
  await expect(read([without(disposed, "appId")])).rejects.toThrow();
  // A kind this App does not know is counted, never shown as one it does.
  expect(await read([{ ...disposed, kind: "later" }, disposed])).toEqual({
    items: [disposed],
    unread: 1,
    next: null,
  });
  await expect(read([without(closed, "sellerName")])).rejects.toThrow();
});

it("refuses an approval with a field it does not know, so nobody answers half a card", async () => {
  const state = {
    agentId: "agent_a",
    enabled: false,
    exceptions: [],
    canSet: true,
  };
  const read = (answer: Answer) =>
    approvals.schema
      .parse({
        list: unused,
        get: unused,
        answer: unused,
        setAutoApprove: unused,
        setFullAccess: unused,
        getFullAccess: () => Promise.resolve(answer),
      })
      .getFullAccess({ agentId: "agent_a" });
  expect(await read(state)).toEqual(state);
  await expect(read({ ...state, later: true })).rejects.toThrow();
});

it("reads the result of a recorded answer, but not a card that waits again", async () => {
  const record = {
    recordId: "record_a",
    requester: {
      principalId: "principal_a",
      agentId: "agent_a",
      sessionId: "session_a",
      displayName: "Oak",
    },
    module: "notes",
    operation: "write",
    access: "write",
    description: {
      title: "Save a note",
      inputBytes: 2,
      inputSha256: "a".repeat(64),
    },
    authorityFence: "fence",
    reversibility: "reversible",
    state: "approved",
    by: { kind: "human", memberId: "member_a" },
    reason: null,
    requestedAt: 1,
    expiresAt: 2,
    updatedAt: 1,
    revision: 2,
  };
  const view = {
    fingerprint: null,
    inputJson: null,
    canAnswer: false,
    canSetAutoApprove: false,
  };
  const answer = (result: Answer) =>
    approvals.schema
      .parse({
        list: unused,
        get: unused,
        answer: () => Promise.resolve(result),
        setAutoApprove: unused,
        setFullAccess: unused,
        getFullAccess: unused,
      })
      .answer({
        recordId: "record_a",
        decision: "approve",
        expectedRevision: 1,
        fingerprint: "a".repeat(64),
      });
  const answered = (state: string, later: Answer) => ({
    kind: "answered",
    view: { ...view, record: { ...record, state, ...later } },
  });
  expect(await answer(answered("approved", { later: true }))).toEqual(
    answered("approved", {}),
  );
  expect(
    await answer({ kind: "refused", reason: "expired", later: true }),
  ).toEqual({ kind: "refused", reason: "expired" });
  await expect(answer(answered("pending", { later: true }))).rejects.toThrow();
  await expect(
    answer({ kind: "answered", view: { ...view, later: true } }),
  ).rejects.toThrow();
});
