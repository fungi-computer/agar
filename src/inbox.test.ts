import type { WorkflowReviewInboxItem } from "./inbox.js";
import { describe, expect, it, vi } from "vitest";
import * as Schema from "effect/Schema";

import {
  watchMemberInbox,
  watchSessionWork,
  laterMemberInboxPageSchema,
  memberInboxPageSchema,
  inboxVisitResultSchema,
  type InboxEventSource,
  type MemberInboxDeltaItem,
  type MemberInboxSnapshot,
} from "./inbox.js";

type Listener = (event: MessageEvent<string>) => void;
type FeedEvent =
  | Readonly<{
      kind: "rows";
      from: number;
      to: number;
      items: readonly MemberInboxDeltaItem[];
      more: boolean;
    }>
  | Readonly<{ kind: "reset"; cursor: number }>;

class FakeEvents implements InboxEventSource {
  readonly listeners = new Map<string, Listener>();
  closed = false;
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, listener);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: FeedEvent) {
    this.listeners.get(type)?.(
      new MessageEvent(type, { data: JSON.stringify(data) }),
    );
  }
}

const row = (sessionId: string, state: "running" | "done", at: number) => ({
  agentId: "agent-a",
  sessionId,
  title: sessionId,
  createdAt: 1,
  lastActivityAt: at,
  state,
});

it("decodes the existing Inbox page continuation and visit acknowledgement", () => {
  const decodePage = Schema.decodeUnknownSync(memberInboxPageSchema);
  for (const next of [null, "owner-continuation"]) {
    const page = { items: [row("existing", "done", 2)], next, cursor: 3 };
    expect(decodePage(page)).toEqual(page);
  }
  for (const cursor of [-1, 1.5])
    expect(() => decodePage({ items: [], next: null, cursor })).toThrow();
  expect(() => decodePage({ error: "not_granted" })).toThrow();
  expect(inboxVisitResultSchema.parse({ visited: true })).toEqual({
    visited: true,
  });
  for (const reply of [
    null,
    undefined,
    { visited: false },
    { error: "not_granted" },
    { visited: true, extra: true },
  ])
    expect(inboxVisitResultSchema.safeParse(reply).success).toBe(false);
});

it("reads a state of a later host as unknown, and still refuses it as a host", () => {
  const later = { ...row("later", "done", 2), state: "resting" };
  const review = {
    kind: "workflow-review",
    key: { runId: "run", nodeId: "look", iteration: "0" },
    installationId: "workflows",
    workflowId: null,
    workflowTitle: "Storyboard",
    reviewTitle: "Keep it?",
    reviewers: "runner",
    show: [],
    openedAt: 1,
    expiresAt: 2,
    state: "napping",
  };
  const page = {
    items: [{ ...later, mood: "calm" }, review, row("known", "done", 2)],
    next: null,
    cursor: 3,
  };
  expect(
    Schema.decodeUnknownSync(laterMemberInboxPageSchema)(page).items,
  ).toEqual([
    { ...later, state: "unknown" },
    { ...review, state: "unknown" },
    row("known", "done", 2),
  ]);
  expect(() => Schema.decodeUnknownSync(memberInboxPageSchema)(page)).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(laterMemberInboxPageSchema)({
      ...page,
      items: [{ ...later, state: 7 }],
    }),
  ).toThrow();
});

it("counts a row of a later kind once, and still refuses a broken row", () => {
  const read = (...items: unknown[]) =>
    Schema.decodeUnknownSync(laterMemberInboxPageSchema)({
      items,
      next: null,
      cursor: 3,
    }).items;
  const invoice = { kind: "invoice", key: { id: 1 }, total: 3 };
  const [first, again, other, known] = read(
    invoice,
    { ...invoice, total: 4 },
    { ...invoice, key: { id: 2 } },
    row("known", "done", 2),
  );
  expect(first).toMatchObject({ kind: "unknown" });
  expect(again).toEqual(first);
  expect(other).not.toEqual(first);
  expect(known).toEqual(row("known", "done", 2));
  // With every field of a chat it is still no chat.
  expect(read({ ...row("known", "done", 2), kind: "invoice" })).toMatchObject([
    { kind: "unknown" },
  ]);
  expect(() => read({ kind: "workflow-review" })).toThrow();
  expect(() => read({ kind: 7 })).toThrow();
  expect(() => read({ agentId: "a", sessionId: "b" })).toThrow();
});

async function flush() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function harness(
  pages: unknown[],
  onAgentChanged?: (agentId: string) => void,
  onReloaded?: () => void,
) {
  const sources: FakeEvents[] = [];
  const snapshots: MemberInboxSnapshot[] = [];
  const requests: string[] = [];
  const feed = watchMemberInbox({
    baseUrl: "https://hub.test/api/teams/t",
    fetch: (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      requests.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/visits"))
        return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(Response.json(pages.shift()));
    },
    openEvents: (url) => {
      const source = new FakeEvents(url);
      sources.push(source);
      return source;
    },
    onChange: (snapshot) => snapshots.push(snapshot),
    onAgentChanged: (agentId) => {
      onAgentChanged?.(agentId);
    },
    onReloaded: () => {
      onReloaded?.();
    },
  });
  return { feed, sources, snapshots, requests };
}

describe("member inbox feed", () => {
  it("fails with its cause when the host never answers, and a refresh recovers", async () => {
    vi.useFakeTimers();
    const failureLog = vi
      .spyOn(globalThis.console, "error")
      .mockImplementation(() => undefined);
    const snapshots: MemberInboxSnapshot[] = [];
    let hung = true;
    const feed = watchMemberInbox({
      baseUrl: "https://hub.test/api/teams/t",
      fetch: () =>
        hung
          ? new Promise<Response>(() => undefined)
          : Promise.resolve(
              Response.json({
                items: [row("back", "done", 2)],
                next: null,
                cursor: 3,
              }),
            ),
      openEvents: (url) => new FakeEvents(url),
      onChange: (snapshot) => snapshots.push(snapshot),
      readDeadlineMs: 20_000,
    });
    try {
      await vi.advanceTimersByTimeAsync(19_999);
      expect(snapshots.map(({ status }) => status)).toEqual(["loading"]);
      await vi.advanceTimersByTimeAsync(1);
      const failed = snapshots.at(-1);
      expect(failed?.status).toBe("error");
      expect(failed?.status === "error" && failed.error.message).toBe(
        "The inbox did not answer within 20 seconds",
      );
      expect(failed?.status === "error" && failed.error.code).toBe("TIMEOUT");

      hung = false;
      await feed.refresh();
      expect(snapshots.at(-1)).toMatchObject({
        status: "live",
        items: [{ sessionId: "back" }],
      });
    } finally {
      feed.close();
      failureLog.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps following the feed when a row takes a state of a later host", async () => {
    const { feed, sources, snapshots } = harness([
      { items: [row("a", "running", 1)], next: null, cursor: 1 },
    ]);
    await flush();
    sources[0]?.listeners.get("rows")?.(
      new MessageEvent("rows", {
        data: JSON.stringify({
          kind: "rows",
          from: 1,
          to: 2,
          more: false,
          items: [{ ...row("a", "running", 2), state: "resting" }],
        }),
      }),
    );
    expect(snapshots.at(-1)).toEqual({
      status: "live",
      items: [{ ...row("a", "running", 2), state: "unknown" }],
    });
    expect(sources).toHaveLength(1);
    feed.close();
  });

  it("keeps a row of a later kind until the host removes it", async () => {
    const { feed, sources, snapshots } = harness([
      { items: [row("a", "running", 1)], next: null, cursor: 1 },
    ]);
    await flush();
    const send = (
      from: number,
      item: Readonly<Record<string, string | number | true>>,
    ) =>
      sources[0]?.listeners.get("rows")?.(
        new MessageEvent("rows", {
          data: JSON.stringify({
            kind: "rows",
            from,
            to: from + 1,
            more: false,
            items: [item],
          }),
        }),
      );
    send(1, { kind: "invoice", key: "one", total: 3 });
    send(2, { kind: "invoice", key: "one", total: 4 });
    expect(snapshots.at(-1)?.items).toHaveLength(2);
    expect(snapshots.at(-1)?.items[1]).toMatchObject({ kind: "unknown" });
    send(3, { kind: "invoice", key: "one", deleted: true });
    expect(snapshots.at(-1)).toEqual({
      status: "live",
      items: [row("a", "running", 1)],
    });
    expect(sources).toHaveLength(1);
    feed.close();
  });

  it("loads a Workflow review beside Sessions without inventing an Agent identity", async () => {
    const review: WorkflowReviewInboxItem = {
      kind: "workflow-review",
      key: { runId: "run-review", nodeId: "look", iteration: "panel/0" },
      installationId: "workflows-installation",
      workflowId: "storyboard",
      workflowTitle: "Storyboard",
      reviewTitle: "Keep this panel?",
      reviewers: "runner",
      show: ["First panel", { file: "storyboards/run-review/panel.png" }],
      choices: ["keep", "redo"],
      openedAt: 100,
      expiresAt: 60_100,
      state: "pending",
    };
    const session = row("conversation", "running", 2);
    const { feed, snapshots, sources } = harness([
      { items: [session, review], next: null, cursor: 3 },
    ]);
    await flush();
    expect(snapshots.at(-1)).toEqual({
      status: "live",
      items: [session, review],
    });
    const rawGraphReview: WorkflowReviewInboxItem = {
      ...review,
      key: { ...review.key, iteration: "panel/1" },
      workflowId: null,
    };
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 3,
      to: 4,
      more: false,
      items: [{ ...review, state: "answered" }, rawGraphReview],
    });
    expect(snapshots.at(-1)?.items).toEqual([
      session,
      { ...review, state: "answered" },
      rawGraphReview,
    ]);
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 4,
      to: 5,
      more: false,
      items: [{ ...review, state: "closed" }],
    });
    expect(snapshots.at(-1)?.items).toEqual([
      session,
      { ...review, state: "closed" },
      rawGraphReview,
    ]);
    feed.close();
  });

  it("loads, follows deltas from its cursor and repairs a missed delta", async () => {
    const { feed, sources, snapshots } = harness([
      { items: [row("a", "running", 1)], next: null, cursor: 3 },
    ]);
    await flush();
    expect(snapshots.at(-1)).toMatchObject({ status: "live" });
    expect(sources[0]?.url).toBe(
      "https://hub.test/api/teams/t/inbox/events?after=3&signals=agent-identity",
    );
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 3,
      to: 4,
      items: [row("a", "done", 2)],
      more: false,
    });
    expect(snapshots.at(-1)?.items).toEqual([row("a", "done", 2)]);

    // Delta 4→5 is lost; 5→6 arrives. The client reopens after 4.
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 5,
      to: 6,
      items: [row("b", "running", 3)],
      more: false,
    });
    expect(sources[0]?.closed).toBe(true);
    expect(sources[1]?.url).toBe(
      "https://hub.test/api/teams/t/inbox/events?after=4&signals=agent-identity",
    );
    expect(snapshots.at(-1)?.items).toHaveLength(1);
    sources[1]?.emit("rows", {
      kind: "rows",
      from: 4,
      to: 6,
      items: [row("c", "done", 4), row("b", "running", 3)],
      more: false,
    });
    expect(snapshots.at(-1)?.items).toEqual([
      row("a", "done", 2),
      row("c", "done", 4),
      row("b", "running", 3),
    ]);
    feed.close();
    expect(sources[1]?.closed).toBe(true);
  });

  it("reloads its first page on reset and records visits with the owner", async () => {
    const { feed, sources, snapshots, requests } = harness([
      { items: [row("a", "done", 1)], next: null, cursor: 9 },
      { items: [row("z", "done", 5)], next: null, cursor: 2 },
    ]);
    await flush();
    sources[0]?.emit("reset", { kind: "reset", cursor: 2 });
    await flush();
    expect(snapshots.at(-1)?.items).toEqual([row("z", "done", 5)]);
    expect(sources[1]?.url).toContain("after=2");
    await feed.visit("agent-a", "z");
    expect(requests).toContain(
      "POST https://hub.test/api/teams/t/inbox/visits",
    );
    feed.close();
  });

  it("drops a Session when its owner publishes a deletion delta", async () => {
    const { feed, sources, snapshots } = harness([
      { items: [row("gone", "done", 2)], next: null, cursor: 4 },
    ]);
    await flush();
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 4,
      to: 5,
      items: [{ agentId: "agent-a", sessionId: "gone", deleted: true }],
      more: false,
    });
    expect(snapshots.at(-1)?.items).toEqual([]);
    feed.close();
  });

  it("refreshes the Agent directory snapshot and resumes its feed", async () => {
    const { feed, sources, snapshots, requests } = harness([
      { items: [], next: null, cursor: 2 },
      { items: [row("first-session", "running", 3)], next: null, cursor: 3 },
    ]);
    await flush();
    await feed.refresh();
    await flush();
    expect(
      requests.filter((request) => request.startsWith("GET ")),
    ).toHaveLength(2);
    expect(sources[0]?.closed).toBe(true);
    expect(sources[1]?.url).toContain("after=3");
    expect(snapshots.at(-1)?.items).toEqual([
      row("first-session", "running", 3),
    ]);
    feed.close();
  });

  it("does not report a pending refresh rejected after its feed closes", async () => {
    let rejectRequest: ((cause: Error) => void) | undefined;
    const pending = new Promise<Response>((_, reject) => {
      rejectRequest = reject;
    });
    const snapshots: MemberInboxSnapshot[] = [];
    const failureLog = vi
      .spyOn(globalThis.console, "error")
      .mockImplementation(() => undefined);
    const feed = watchMemberInbox({
      baseUrl: "https://hub.test/api/teams/t",
      fetch: () => pending,
      openEvents: (url) => new FakeEvents(url),
      onChange: (snapshot) => snapshots.push(snapshot),
    });
    try {
      feed.close();
      if (!rejectRequest) throw new Error("Inbox request did not start");
      rejectRequest(new Error("Navigation canceled the pending request"));
      await flush();
      expect(snapshots.map(({ status }) => status)).toEqual(["loading"]);
      expect(failureLog).not.toHaveBeenCalled();
    } finally {
      feed.close();
      failureLog.mockRestore();
    }
  });

  it("continues to report a failed refresh while its feed is active", async () => {
    const snapshots: MemberInboxSnapshot[] = [];
    const failureLog = vi
      .spyOn(globalThis.console, "error")
      .mockImplementation(() => undefined);
    const feed = watchMemberInbox({
      baseUrl: "https://hub.test/api/teams/t",
      fetch: () => Promise.reject(new Error("Inbox request failed")),
      openEvents: (url) => new FakeEvents(url),
      onChange: (snapshot) => snapshots.push(snapshot),
    });
    try {
      await flush();
      expect(snapshots.map(({ status }) => status)).toEqual([
        "loading",
        "error",
      ]);
      const entry: unknown = JSON.parse(String(failureLog.mock.calls[0]?.[0]));
      expect(entry).toMatchObject({
        source: "agar",
        operation: "inbox.refresh",
        failureKind: "Error",
        reason: "internal",
        cause: { kind: "error", name: "Error" },
      });
      expect(entry).toHaveProperty(
        "ref",
        expect.stringMatching(/^[a-f0-9-]{36}$/u),
      );
    } finally {
      feed.close();
      failureLog.mockRestore();
    }
  });
});

it("invalidates Working on disconnect and rereads the owner before reconnecting", async () => {
  const { feed, sources, snapshots } = harness([
    { items: [row("a", "running", 1)], next: null, cursor: 1 },
    { items: [row("a", "done", 2)], next: null, cursor: 2 },
  ]);
  await flush();
  sources[0]?.listeners.get("error")?.(new MessageEvent("error"));
  expect(snapshots.at(-1)?.status).toBe("error");
  sources[0]?.listeners.get("open")?.(new MessageEvent("open"));
  await flush();
  expect(snapshots.at(-1)).toEqual({
    status: "live",
    items: [row("a", "done", 2)],
  });
  feed.close();
});

describe("transient stream disconnects", () => {
  it("is status, not a console error, when the stream reconnects", async () => {
    vi.useFakeTimers();
    const failureLog = vi
      .spyOn(globalThis.console, "error")
      .mockImplementation(() => undefined);
    try {
      const { feed, sources, snapshots } = harness([
        { items: [row("a", "running", 1)], next: null, cursor: 1 },
        { items: [row("a", "done", 2)], next: null, cursor: 2 },
      ]);
      await vi.advanceTimersByTimeAsync(0);
      sources[0]?.listeners.get("error")?.(new MessageEvent("error"));
      expect(snapshots.at(-1)?.status).toBe("error");
      await vi.advanceTimersByTimeAsync(5_000);
      sources[0]?.listeners.get("open")?.(new MessageEvent("open"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(snapshots.at(-1)?.status).toBe("live");
      expect(failureLog).not.toHaveBeenCalled();
      feed.close();
    } finally {
      failureLog.mockRestore();
      vi.useRealTimers();
    }
  });

  it("reports one failure when the stream never comes back", async () => {
    vi.useFakeTimers();
    const failureLog = vi
      .spyOn(globalThis.console, "error")
      .mockImplementation(() => undefined);
    try {
      const { feed, sources } = harness([
        { items: [row("a", "running", 1)], next: null, cursor: 1 },
      ]);
      await vi.advanceTimersByTimeAsync(0);
      const error = () =>
        sources[0]?.listeners.get("error")?.(new MessageEvent("error"));
      error();
      error();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(failureLog).toHaveBeenCalledOnce();
      const entry: unknown = JSON.parse(String(failureLog.mock.calls[0]?.[0]));
      expect(entry).toMatchObject({
        source: "agar",
        operation: "inbox.observe",
        failureKind: "Error",
        reason: "internal",
        cause: { kind: "error", name: "Error" },
      });
      expect(entry).toHaveProperty(
        "ref",
        expect.stringMatching(/^[a-f0-9-]{36}$/u),
      );
      feed.close();
    } finally {
      failureLog.mockRestore();
      vi.useRealTimers();
    }
  });

  it("tells the host an Agent's identity changed without adding a row", async () => {
    const changed: string[] = [];
    const { feed, snapshots, sources } = harness(
      [{ items: [row("conversation", "running", 2)], next: null, cursor: 3 }],
      (agentId) => {
        changed.push(agentId);
      },
    );
    await flush();
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 3,
      to: 4,
      items: [{ kind: "agent-identity", agentId: "agent-a" }],
      more: false,
    });
    expect(changed).toEqual(["agent-a"]);
    // The signal is not a row: the snapshot keeps exactly its Session.
    expect(snapshots.at(-1)?.items.map((item) => item)).toHaveLength(1);
    // The cursor moved, so the next delta continues from it.
    sources[0]?.emit("rows", {
      kind: "rows",
      from: 4,
      to: 5,
      items: [row("conversation", "done", 9)],
      more: false,
    });
    expect(snapshots.at(-1)?.items[0]).toMatchObject({ state: "done" });
    feed.close();
  });
});

it("refreshes the Agent directory once after a reconnect that skipped changes", async () => {
  let reloaded = 0;
  const { feed, sources, snapshots } = harness(
    [
      { items: [row("a", "running", 1)], next: null, cursor: 1 },
      { items: [row("a", "running", 1)], next: null, cursor: 5 },
    ],
    undefined,
    () => {
      reloaded += 1;
    },
  );
  await flush();
  // The first load is not a reload: nothing was skipped.
  expect(reloaded).toBe(0);
  // The stream drops; an Agent is renamed meanwhile; the stream comes back and
  // rereads the owner, jumping the cursor past the rename.
  sources[0]?.listeners.get("error")?.(new MessageEvent("error"));
  sources[0]?.listeners.get("open")?.(new MessageEvent("open"));
  await flush();
  expect(snapshots.at(-1)?.status).toBe("live");
  expect(reloaded).toBe(1);
  expect(sources.at(-1)?.url).toContain("after=5");
  feed.close();
});

it("backs off instead of reconnecting in a loop when a delta cannot be decoded", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const { feed, sources } = harness([
      { items: [row("a", "running", 1)], next: null, cursor: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(0);
    const bad = () =>
      sources.at(-1)?.listeners.get("rows")?.(
        new MessageEvent("rows", { data: '{"kind":"rows","items":[{"x":1}]}' }),
      );
    bad();
    // Not an immediate reopen: the retry waits, and the wait grows.
    expect(sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(2);
    bad();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(sources).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(3);
    feed.close();
  } finally {
    log.mockRestore();
    vi.useRealTimers();
  }
});

it("tells a conversation's run state only when one changes", async () => {
  const streams: FakeEvents[] = [];
  const told: unknown[] = [];
  const stop = watchSessionWork(
    {
      baseUrl: "/team",
      fetch: () =>
        Promise.resolve(
          Response.json({
            items: [row("one", "running", 2)],
            next: null,
            cursor: 1,
          }),
        ),
      openEvents: (url) => {
        const events = new FakeEvents(url);
        streams.push(events);
        return events;
      },
    },
    (sessions) => told.push(sessions),
  );
  await flush();
  const change = (from: number, state: "running" | "done") => {
    streams[0]?.emit("rows", {
      kind: "rows",
      from,
      to: from + 1,
      items: [row("one", state, from + 2)],
      more: false,
    });
  };
  change(1, "running");
  change(2, "done");
  const one = { agentId: "agent-a", sessionId: "one" };
  expect(told).toEqual([
    [{ ...one, state: "running" }],
    [{ ...one, state: "done" }],
  ]);
  stop();
  expect(streams[0]?.closed).toBe(true);
});

it("reads a failed first inbox again, after a pause", async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
  let reads = 0;
  const told: unknown[] = [];
  const stop = watchSessionWork(
    {
      baseUrl: "/team",
      fetch: () => {
        reads += 1;
        return Promise.resolve(
          reads === 1
            ? new Response(null, { status: 503 })
            : Response.json({
                items: [row("one", "running", 2)],
                next: null,
                cursor: 1,
              }),
        );
      },
      openEvents: (url) => new FakeEvents(url),
    },
    (sessions) => told.push(sessions),
  );
  try {
    await vi.advanceTimersByTimeAsync(2_000);
    expect(reads).toBe(2);
    expect(told).toHaveLength(1);
  } finally {
    stop();
    vi.useRealTimers();
  }
});
