import {
  agentIdentityInboxItemSchema,
  memberInboxDeltaItemSchema,
  memberInboxItemSchema,
  memberInboxItemKey,
  memberInboxSessionSchema,
  workflowReviewInboxItemSchema,
} from "@fungi.computer/puffball/inbox";
export {
  memberInboxItemSchema,
  memberInboxDeltaItemSchema,
  memberInboxSessionSchema,
  workflowReviewInboxItemSchema,
  workflowReviewKeySchema,
  memberInboxKey,
  memberInboxItemKey,
  type MemberInboxItem,
  type MemberInboxDeltaItem,
  type MemberInboxSession,
  type WorkflowReviewInboxItem,
  type WorkflowReviewKey,
} from "@fungi.computer/puffball/inbox";
// Its own module: an App's first view reads the inbox, not the notices.
export { readTeamInboxNoticePage } from "./internal/inbox-notices.js";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as Struct from "effect/Struct";
import * as z from "zod";
import { reportCatchFailure } from "./failure.js";
import { AppError } from "./errors.js";

/**
 * Client for one member's inbox feed. The host's member owner decides nothing
 * here either: this module keeps the rows it is sent, resumes from its member
 * cursor, and re-reads whenever a delta could have been missed. It never
 * polls.
 */

const time = Schema.Number.pipe(
  Schema.check(Schema.isInt()),
  Schema.check(Schema.isGreaterThanOrEqualTo(0)),
);

/** A member Inbox page and its owner-issued continuation and revision. */
export const memberInboxPageSchema = Schema.Struct({
  items: Schema.Array(memberInboxItemSchema),
  next: Schema.NullOr(Schema.String),
  cursor: time,
});

/** A successful visit to an existing admitted Inbox Session. */
export const inboxVisitResultSchema = z.strictObject({
  visited: z.literal(true),
});

// What an App reads. The host may be of a later release: a field this App does
// not know is dropped, and a state it does not know is read as "unknown": the
// row is there, and nothing is claimed about it. The schemas above stay closed;
// they check what a host sends.
const [closedSession, unavailableSession] = memberInboxSessionSchema.members;
/** The state, or "unknown" for any text a later host may send. */
const laterState = <const Known extends string>(known: readonly Known[]) =>
  Schema.String.pipe(
    Schema.decodeTo(Schema.Literals([...known, "unknown"]), {
      decode: SchemaGetter.transform(
        (state) => known.find((item) => item === state) ?? "unknown",
      ),
      encode: SchemaGetter.transform((state: string) => state),
    }),
  );
/** One Inbox Session as an App reads it. */
export const laterMemberInboxSessionSchema = Schema.Union([
  unavailableSession,
  closedSession.mapFields(
    Struct.assign({ state: laterState(closedSession.fields.state.literals) }),
  ),
]);
/** An Inbox Session whose state may be one this App does not know. */
export type LaterMemberInboxSession = typeof laterMemberInboxSessionSchema.Type;
const knownKinds: readonly string[] = [
  workflowReviewInboxItemSchema.fields.kind.literal,
  agentIdentityInboxItemSchema.fields.kind.literal,
];
const name = Schema.optionalKey(Schema.String);
/**
 * A row of a kind this App does not know. It may need the person, so it is not
 * left out: `id` names it, so that it is counted once and can be removed.
 */
const unknownRowSchema = Schema.Struct({
  kind: Schema.String.check(
    Schema.makeFilter((kind) => !knownKinds.includes(kind)),
  ),
  agentId: name,
  sessionId: name,
  installationId: name,
  key: Schema.optionalKey(Schema.Json),
  deleted: Schema.optionalKey(Schema.Literal(true)),
}).pipe(
  Schema.decodeTo(
    Schema.Struct({
      kind: Schema.Literal("unknown"),
      id: Schema.String,
      deleted: Schema.optionalKey(Schema.Literal(true)),
    }),
    {
      decode: SchemaGetter.transform(({ deleted, ...row }) => ({
        kind: "unknown" as const,
        id: JSON.stringify([
          row.kind,
          row.agentId,
          row.sessionId,
          row.installationId,
          row.key,
        ]),
        ...(deleted && { deleted }),
      })),
      encode: SchemaGetter.transform((row) => row),
    },
  ),
);
/**
 * One Inbox row as an App reads it. A chat has no kind, so a row of an unknown
 * kind is taken out first: with all fields of a chat it would be read as one.
 */
export const laterMemberInboxItemSchema = Schema.Union([
  unknownRowSchema,
  laterMemberInboxSessionSchema,
  workflowReviewInboxItemSchema.mapFields(
    Struct.assign({
      state: laterState(workflowReviewInboxItemSchema.fields.state.literals),
    }),
  ),
]);
/** An Inbox row whose state or kind may be one this App does not know. */
export type LaterMemberInboxItem = typeof laterMemberInboxItemSchema.Type;
/** An Inbox page as an App reads it. */
export const laterMemberInboxPageSchema = memberInboxPageSchema.mapFields(
  Struct.assign({ items: Schema.Array(laterMemberInboxItemSchema) }),
);

const decodePage = Schema.decodeUnknownSync(laterMemberInboxPageSchema);
const [, , deletedSession] = memberInboxDeltaItemSchema.members;
const laterDeltaItemSchema = Schema.Union([
  laterMemberInboxItemSchema,
  agentIdentityInboxItemSchema,
  deletedSession,
]);
type LaterDeltaItem = typeof laterDeltaItemSchema.Type;
const decodeRows = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      kind: Schema.Literal("rows"),
      from: time,
      to: time,
      items: Schema.Array(laterDeltaItemSchema),
      more: Schema.Boolean,
    }),
  ),
);

/** Pages the first read loads; later rows arrive as deltas. */
export const memberInboxInitialPages = 5;
const inboxFailure = (
  message: string,
  code: AppError["code"],
  cause?: unknown,
) => new AppError(message, { code, retryable: true, cause });

/**
 * How long one inbox page read may take before the load gives up and says so.
 * A healthy read answers in well under a second; this is generous so a slow
 * host or a long first page never trips it, and it bounds a host that never
 * answers so the list ends in a stated failure with Retry, never "loading".
 */
export const memberInboxReadDeadlineMs = 20_000;
/** How long a stream may stay down before the outage is reported once. */
const memberInboxOutageReportMs = 30_000;

/** Minimal EventSource surface, so a capability fetch can carry the stream. */
export type InboxEventSource = {
  addEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ): void;
  close(): void;
};

export type MemberInboxSnapshot = Readonly<
  | {
      items: readonly LaterMemberInboxItem[];
      status: "loading" | "live";
    }
  | {
      items: readonly LaterMemberInboxItem[];
      status: "error";
      /** The typed failure: what went wrong, in words fit to show once. */
      error: AppError;
    }
>;

export type MemberInboxFeed = Readonly<{
  /** Record that the member opened a Session; the owner moves its row. */
  visit: (agentId: string, sessionId: string) => Promise<void>;
  /** Re-register the current Agent directory and reload rows after a new Agent. */
  refresh: () => Promise<void>;
  close: () => void;
}>;

/**
 * Load the member inbox, then follow its deltas. A delta that does not start
 * at this client's cursor means one was missed: the stream is reopened from
 * the cursor, and the owner replays every change after it. `reset` reloads.
 */
export function watchMemberInbox(
  options: Readonly<{
    /** Base that serves `/inbox`, `/inbox/events` and `/inbox/visits`. */
    baseUrl: string;
    fetch: typeof globalThis.fetch;
    openEvents: (url: string) => InboxEventSource;
    onChange: (snapshot: MemberInboxSnapshot) => void;
    /** How long one page read may take; tests shorten it. */
    readDeadlineMs?: number;
    /**
     * An Agent's name or avatar changed somewhere (another tab, the Members
     * page, the Agent itself). The signal carries no identity: re-read it.
     */
    onAgentChanged?: (agentId: string) => void;
    /**
     * The feed was reloaded over an earlier cursor (a reconnect, a reset or a
     * refresh), so changes made meanwhile, such as Agent renames, were skipped:
     * read anything cached from the owner again.
     */
    onReloaded?: () => void;
  }>,
): MemberInboxFeed {
  const items = new Map<string, LaterMemberInboxItem>();
  let cursor = 0;
  let closed = false;
  let events: InboxEventSource | undefined;
  let generation = 0;
  let loadedOnce = false;
  // A delta this client cannot decode is retried after a growing pause, so a
  // newer Hub never drives an older client into a tight reconnect loop.
  let decodeRetryMs = 1_000;
  let decodeRetry: ReturnType<typeof setTimeout> | undefined;
  let outage: ReturnType<typeof setTimeout> | undefined;
  const clearOutage = () => {
    clearTimeout(outage);
    outage = undefined;
  };

  const readDeadlineMs = options.readDeadlineMs ?? memberInboxReadDeadlineMs;
  const emit = (status: "loading" | "live") => {
    if (!closed) options.onChange({ items: [...items.values()], status });
  };
  const emitError = (error: AppError) => {
    if (!closed)
      options.onChange({ items: [...items.values()], status: "error", error });
  };
  const upsert = (list: readonly LaterDeltaItem[]) => {
    for (const item of list) {
      if ("kind" in item && item.kind === "agent-identity") {
        // A change signal, not a row: it never enters the snapshot.
        options.onAgentChanged?.(item.agentId);
        continue;
      }
      const key = memberInboxItemKey(item);
      if ("deleted" in item) items.delete(key);
      else items.set(key, item);
    }
  };

  const follow = () => {
    events?.close();
    clearOutage();
    const current = ++generation;
    const source = options.openEvents(
      // `signals` opts in to Agent identity changes; a reader without it never
      // receives them.
      `${options.baseUrl}/inbox/events?after=${String(cursor)}&signals=agent-identity`,
    );
    events = source;
    let disconnected = false;
    source.addEventListener("error", () => {
      if (closed || current !== generation) return;
      disconnected = true;
      // The transport reconnects by itself: that is status. Only a stream
      // that stays down is a failure, reported once.
      outage ??= setTimeout(() => {
        outage = undefined;
        if (closed || current !== generation) return;
        reportCatchFailure(
          "inbox.observe",
          new Error("Member inbox stream disconnected"),
        );
      }, memberInboxOutageReportMs);
      emitError(inboxFailure("The inbox stream disconnected", "DISCONNECTED"));
    });
    source.addEventListener("open", () => {
      if (closed || current !== generation || !disconnected) return;
      clearOutage();
      // A transport reconnect is not an owner refresh. Read before claiming live.
      void load();
    });
    source.addEventListener("rows", (event) => {
      if (closed || current !== generation) return;
      let delta: ReturnType<typeof decodeRows>;
      try {
        delta = decodeRows(event.data);
      } catch (cause) {
        reportCatchFailure("inbox.decode-event", cause);
        emit("loading");
        clearTimeout(decodeRetry);
        const wait = decodeRetryMs;
        decodeRetryMs = Math.min(decodeRetryMs * 2, 60_000);
        events?.close();
        decodeRetry = setTimeout(() => {
          decodeRetry = undefined;
          if (!closed && current === generation) follow();
        }, wait);
        return;
      }
      decodeRetryMs = 1_000;
      if (delta.from !== cursor) {
        // A missed delta: resume from what this client actually holds.
        emit("loading");
        follow();
        return;
      }
      upsert(delta.items);
      cursor = delta.to;
      emit("live");
    });
    source.addEventListener("reset", () => {
      if (closed || current !== generation) return;
      void load();
    });
  };

  /** One page read, bounded: past the deadline it fails with its cause. */
  const readPage = (url: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(
          inboxFailure(
            `The inbox did not answer within ${String(readDeadlineMs / 1000)} seconds`,
            "TIMEOUT",
          ),
        );
      }, readDeadlineMs);
    });
    const read = options
      .fetch(url, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok)
          throw inboxFailure(
            `The inbox answered with status ${String(response.status)}`,
            "HOST_FAILURE",
          );
        return decodePage(await response.json());
      });
    return Promise.race([read, limit]).finally(() => {
      clearTimeout(timer);
    });
  };

  const load = async () => {
    const current = ++generation;
    events?.close();
    events = undefined;
    emit("loading");
    try {
      items.clear();
      let after: string | null = null;
      let first = true;
      for (let page = 0; page < memberInboxInitialPages; page += 1) {
        const query: string =
          after === null ? "" : `?after=${encodeURIComponent(after)}`;
        const read = await readPage(`${options.baseUrl}/inbox${query}`);
        if (closed || current !== generation) return;
        // Deltas resume after the first page's cursor; later pages only add.
        if (first) cursor = read.cursor;
        first = false;
        upsert(read.items);
        after = read.next;
        if (after === null) break;
      }
      emit("live");
      follow();
      if (loadedOnce) options.onReloaded?.();
      loadedOnce = true;
    } catch (cause) {
      if (closed || current !== generation) return;
      reportCatchFailure("inbox.refresh", cause);
      emitError(
        cause instanceof AppError
          ? cause
          : inboxFailure(
              "The inbox could not be loaded",
              "HOST_FAILURE",
              cause,
            ),
      );
    }
  };

  void load();
  return Object.freeze({
    refresh: () => (closed ? Promise.resolve() : load()),
    visit: async (agentId: string, sessionId: string) => {
      const response = await options.fetch(`${options.baseUrl}/inbox/visits`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentId, sessionId }),
      });
      if (!response.ok && response.status !== 404)
        throw new Error("Visit was not recorded");
    },
    close: () => {
      closed = true;
      generation += 1;
      clearOutage();
      clearTimeout(decodeRetry);
      events?.close();
    },
  });
}

/** One conversation's stored run state, as the member inbox tells it. */
export type SessionWork = Readonly<{
  agentId: string;
  sessionId: string;
  state: "needs_you" | "running" | "errored" | "done";
}>;

function sessionWork(
  items: readonly LaterMemberInboxItem[],
): readonly SessionWork[] {
  return items
    .flatMap((item) =>
      "kind" in item || item.state === "unavailable" || item.state === "unknown"
        ? []
        : [
            {
              agentId: item.agentId,
              sessionId: item.sessionId,
              state: item.state,
            },
          ],
    )
    .sort((a, b) => a.sessionId.localeCompare(b.sessionId));
}

/**
 * One read of the run state of the member's conversations, for a host that
 * learns of changes its own way.
 */
export async function readSessionWork(
  options: Pick<Parameters<typeof watchMemberInbox>[0], "baseUrl" | "fetch">,
): Promise<readonly SessionWork[]> {
  const response = await options.fetch(`${options.baseUrl}/inbox`, {
    cache: "no-store",
  });
  if (!response.ok)
    throw inboxFailure(
      `The inbox answered with status ${String(response.status)}`,
      "HOST_FAILURE",
    );
  return sessionWork(decodePage(await response.json()).items);
}

/**
 * Hear the run state of the member's conversations from the inbox feed, only
 * when one changes. It never polls, and it tries a failed read again after a
 * growing pause; call the returned function to stop.
 */
export function watchSessionWork(
  options: Pick<
    Parameters<typeof watchMemberInbox>[0],
    "baseUrl" | "fetch" | "openEvents"
  >,
  onChange: (sessions: readonly SessionWork[]) => void,
): () => void {
  let told: string | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 1_000;
  const feed = watchMemberInbox({
    ...options,
    onChange: (snapshot) => {
      // A dropped stream reconnects by itself; a failed read does not.
      if (
        snapshot.status === "error" &&
        snapshot.error.code !== "DISCONNECTED"
      ) {
        retry ??= setTimeout(() => {
          retry = undefined;
          void feed.refresh();
        }, retryMs);
        retryMs = Math.min(retryMs * 2, 60_000);
      }
      if (snapshot.status !== "live") return;
      retryMs = 1_000;
      const sessions = sessionWork(snapshot.items);
      const next = JSON.stringify(sessions);
      if (next === told) return;
      told = next;
      onChange(sessions);
    },
  });
  return () => {
    clearTimeout(retry);
    feed.close();
  };
}
