import {
  ApprovalAccessSchema,
  ApprovalRecordSchema,
} from "@fungi.computer/approvals";
import { RpcTarget, newMessagePortRpcSession } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import { expect, it, onTestFinished } from "vitest";
import { approvals } from "./approvals.js";
import { AppError } from "./errors.js";

// `install-apps` builds the current App for whatever Oyster it meets, so an App
// can be newer than its host. These are the inputs release 0.163 reads
// (packages/approvals/src/contract.ts at dcd4c8b00f); it refuses any other field.
const recordId = Schema.String;
const inputs = {
  list: Schema.Struct({
    state: Schema.optionalKey(Schema.String),
    cursor: Schema.optionalKey(Schema.String),
    limit: Schema.optionalKey(Schema.Int),
  }),
  get: Schema.Struct({ recordId }),
  answer: Schema.Struct({
    recordId,
    decision: Schema.Literals(["approve", "deny"]),
    expectedRevision: Schema.Int,
    denialNote: Schema.optionalKey(Schema.String),
  }),
  getFullAccess: Schema.Struct({ agentId: Schema.String }),
  setFullAccess: Schema.Struct({
    agentId: Schema.String,
    enabled: Schema.Boolean,
  }),
};
const record = Schema.decodeUnknownSync(ApprovalRecordSchema)({
  recordId: "approval:one",
  requester: {
    principalId: "agent",
    agentId: "agent",
    sessionId: "session",
    displayName: "Agent",
  },
  module: "notes",
  operation: "save",
  access: "write",
  reversibility: "reversible",
  description: {
    title: "Save a note",
    inputBytes: 2,
    inputSha256: "a".repeat(64),
  },
  authorityFence: "grant:one",
  requestedAt: 1,
  expiresAt: 100,
  state: "pending",
  by: null,
  reason: null,
  updatedAt: 1,
  revision: 1,
});
const view = {
  record,
  inputJson: "{}",
  canAnswer: true,
  canSetAutoApprove: true,
};
const rule = {
  module: "notes",
  access: Schema.decodeUnknownSync(ApprovalAccessSchema)("write"),
  enabled: true,
  scope: "agent" as const,
};

/** A host of 0.163 behind a real App connection, and every call it accepted. */
function earlierHost(fingerprints = false) {
  const accepted: string[] = [];
  const requests: unknown[] = [];
  const listSchema = fingerprints
    ? Schema.Struct({
        ...inputs.list.fields,
        readsFingerprint: Schema.optionalKey(Schema.Boolean),
      })
    : inputs.list;
  const getSchema = fingerprints
    ? Schema.Struct({
        ...inputs.get.fields,
        readsFingerprint: Schema.optionalKey(Schema.Boolean),
      })
    : inputs.get;
  const currentView = fingerprints
    ? { ...view, fingerprint: "b".repeat(64) }
    : view;
  let enabled = false;
  const read = <T>(name: string, schema: Schema.Decoder<T>, input: T): T => {
    try {
      const value = Schema.decodeUnknownSync(schema, {
        onExcessProperty: "error",
      })(input);
      accepted.push(name);
      requests.push(value);
      return value;
    } catch (cause) {
      throw new AppError("Invalid approval request", {
        code: "INVALID_ARGUMENT",
        retryable: false,
        cause,
      });
    }
  };
  const state = () => ({
    agentId: "agent",
    enabled,
    exceptions: [rule],
    canSet: true,
  });
  class Host extends RpcTarget {
    async list(input: typeof inputs.list.Type) {
      read("list", listSchema, input);
      return Promise.resolve({ items: [currentView], nextCursor: null });
    }
    async get(input: typeof inputs.get.Type) {
      read("get", getSchema, input);
      return Promise.resolve(currentView);
    }
    async answer(input: typeof inputs.answer.Type) {
      const { decision } = read("answer", inputs.answer, input);
      return Promise.resolve({
        kind: "answered",
        view: {
          ...view,
          canAnswer: false,
          record: {
            ...record,
            state: decision === "approve" ? "approved" : "denied",
            revision: 2,
          },
        },
      });
    }
    async setAutoApprove() {
      return Promise.reject(new Error("Not part of this test"));
    }
    async getFullAccess(input: typeof inputs.getFullAccess.Type) {
      read("getFullAccess", inputs.getFullAccess, input);
      return Promise.resolve(state());
    }
    async setFullAccess(input: typeof inputs.setFullAccess.Type) {
      enabled = read("setFullAccess", inputs.setFullAccess, input).enabled;
      return Promise.resolve({ kind: "updated", state: state() });
    }
  }
  const { port1, port2 } = new MessageChannel();
  const peer = newMessagePortRpcSession(port1, new Host());
  const app = approvals.schema.parse(newMessagePortRpcSession(port2));
  onTestFinished(() => {
    peer[Symbol.dispose]();
    port1.close();
    port2.close();
  });
  return { app, accepted, requests, currentView };
}

it("reads and answers approvals on a host of 0.163", async () => {
  const { app, accepted } = earlierHost();
  const page = await app.list({
    state: "pending",
    limit: 100,
    readsFingerprint: true,
    readsPrice: true,
  });
  expect(page.items).toEqual([view]);
  expect(
    await app.get({
      recordId: record.recordId,
      readsFingerprint: true,
      readsPrice: true,
    }),
  ).toEqual(view);
  const answer = { recordId: record.recordId, expectedRevision: 1 };
  expect(await app.answer({ ...answer, decision: "approve" })).toMatchObject({
    view: { record: { state: "approved" } },
  });
  expect(await app.answer({ ...answer, decision: "deny" })).toMatchObject({
    view: { record: { state: "denied" } },
  });
  expect(accepted).toEqual(["list", "get", "answer", "answer"]);
});

it("drops readsPrice first and preserves fingerprints on the pre-price Hub, for list and get", async () => {
  const { app, requests, currentView } = earlierHost(true);
  expect(await app.list({ readsPrice: true, readsFingerprint: true })).toEqual({
    items: [currentView],
    nextCursor: null,
  });
  expect(
    await app.get({
      recordId: record.recordId,
      readsPrice: true,
      readsFingerprint: true,
    }),
  ).toEqual(currentView);
  expect(requests).toEqual([
    { readsFingerprint: true },
    { recordId: record.recordId, readsFingerprint: true },
  ]);
});

it("reads and changes Full access on a host of 0.163, once", async () => {
  const { app, accepted } = earlierHost();
  const agentId = "agent";
  expect(
    await app.getFullAccess({ agentId, readsRuleDetails: true }),
  ).toMatchObject({ enabled: false, exceptions: [rule] });
  expect(
    await app.setFullAccess({ agentId, enabled: true, readsRuleDetails: true }),
  ).toMatchObject({ kind: "updated", state: { enabled: true } });
  expect(accepted).toEqual(["getFullAccess", "setFullAccess"]);
});

it("asks once when the host fails for another reason", async () => {
  let calls = 0;
  const failing = () => {
    calls += 1;
    return Promise.reject(
      new AppError("The approvals service is unavailable", {
        code: "HOST_FAILURE",
        retryable: true,
      }),
    );
  };
  const app = approvals.schema.parse({
    list: failing,
    get: failing,
    answer: failing,
    setAutoApprove: failing,
    getFullAccess: failing,
    setFullAccess: failing,
  });
  await expect(app.list({ readsFingerprint: true })).rejects.toMatchObject({
    code: "HOST_FAILURE",
  });
  expect(calls).toBe(1);
});
