import * as z from "zod";
import { teamRoleSchema } from "@fungi.computer/cairn/team-role";

/** As long as an Agent's own name may be, so naming one never refuses its mail. */
const authorName = z.string().min(1).max(256);
const authorId = z.string().min(1).max(256);

/** A signed-in Team member; `id` is their bare member id. */
const memberAuthorSchema = z.strictObject({
  kind: z.literal("member"),
  id: authorId,
  name: authorName,
  /** Rights at the member door's decision, kept on an explicit Resume receipt. */
  authority: z
    .union([
      z.strictObject({ kind: z.literal("team"), role: teamRoleSchema }),
      z.strictObject({
        kind: z.literal("local"),
        /** The host's current permission mode, recorded for audit, not interpreted here. */
        mode: z.string().min(1).max(64),
      }),
    ])
    .exactOptional(),
});
/** A Team key acting for a host; `id` is the key id. */
const teamKeyAuthorSchema = z.strictObject({
  kind: z.literal("team-key"),
  id: authorId,
  name: authorName,
});

/** The only authors a forwarded request can carry: a member or a Team key. */
export const RequestAuthorSchema = z.discriminatedUnion("kind", [
  memberAuthorSchema,
  teamKeyAuthorSchema,
]);

/**
 * Who a Session line came from, as the admitting host authenticated them. The
 * `kind` tag is the namespace of `id`: a channel party whose id reads
 * `member:x` is still a channel party. Only the host stamps this; no caller
 * reads an id's text to learn what kind of sender it is.
 */
export const FungiAuthorSchema = z.lazy(() =>
  z.discriminatedUnion("kind", [
    memberAuthorSchema,
    teamKeyAuthorSchema,
    /** An installed App; `id` is its installation id. */
    z.strictObject({ kind: z.literal("app"), id: authorId, name: authorName }),
    /** Another Agent the host admitted a delegated send or reply from. */
    z.strictObject({
      kind: z.literal("agent"),
      id: authorId,
      name: authorName,
    }),
    /** The Hub/system itself. */
    z.strictObject({
      kind: z.literal("system"),
      id: authorId,
      name: authorName,
    }),
    /** A party outside the Team on a channel; `id` is the sender's own, unverified id. */
    z.strictObject({
      kind: z.literal("channel"),
      channel: z.enum([
        "visitor",
        "discord-user",
        "email-sender",
        "player",
        "source",
      ]),
      id: authorId,
      name: authorName,
    }),
  ]),
);
/** Who a Session line came from, as the admitting host authenticated them. */
export type FungiAuthor = z.infer<typeof FungiAuthorSchema>;

/** The kinds of author the host stamps from an authenticated request. */
export type RequestAuthor = z.infer<typeof RequestAuthorSchema>;

/** The bare member id of a member author; null for every other kind. */
export function authorMemberId(author: FungiAuthor | undefined): string | null {
  return author?.kind === "member" ? author.id : null;
}

/** A stable, collision-free key for one author, for grouping and DOM identity. */
export function authorKey(author: FungiAuthor): string {
  return author.kind === "channel"
    ? `channel:${author.channel}:${author.id}`
    : `${author.kind}:${author.id}`;
}

/** Whether the author is this channel party; a member of the same id is not. */
export function isChannelParty(
  author: FungiAuthor | undefined,
  channel: Extract<FungiAuthor, { kind: "channel" }>["channel"],
  id: string,
): boolean {
  return (
    author?.kind === "channel" && author.channel === channel && author.id === id
  );
}

const identifier = z.lazy(() => z.string().min(1).max(256));

/** Work that ran and ended, named by the replying Session's own command. */
const settledReplySchema = z.lazy(() =>
  z.strictObject({
    agentId: identifier,
    sessionId: identifier,
    commandId: identifier,
    /** The exact settlement outcome; failures are never collapsed. */
    outcome: z.enum([
      "completed",
      "failed",
      "interrupted",
      "cancelled",
      "outcome_unknown",
    ]),
    /** Bounded, single-line terminal diagnostic for work that did not complete. */
    diagnostic: z.string().min(1).max(200).exactOptional(),
    /** Open items of the replying Session that now wait on the recipient. */
    waitingOnYou: z
      .array(
        z.strictObject({
          itemId: identifier,
          kind: z.string().min(1).max(64),
          summary: z.string().min(1).max(200),
        }),
      )
      .min(1)
      .max(8)
      .exactOptional(),
  }),
);

/** Work that was never delivered: no command ran, so there is none to name. */
const undeliverableReplySchema = z.lazy(() =>
  z.strictObject({
    agentId: identifier,
    /** Absent when the work was to open the recipient's first Session. */
    sessionId: identifier.exactOptional(),
    outcome: z.literal("undeliverable"),
    reason: z.enum(["recipient_offline", "recipient_left"]),
  }),
);

/**
 * A delegated Agent's reply as the admitting host authenticated it against the
 * mail it sent. `commandId` is the replying Session's accepted command, the
 * same id as the sender's `agents.send` receipt.
 */
export const FungiDelegationReplySchema = z.lazy(() =>
  z.discriminatedUnion("outcome", [
    settledReplySchema,
    undeliverableReplySchema,
  ]),
);
/** A delegated Agent's reply as the admitting host authenticated it. */
export type FungiDelegationReply = z.infer<typeof FungiDelegationReplySchema>;

const workSources = z
  .array(
    z.strictObject({
      sessionId: identifier,
      bindingId: identifier,
      provider: z.string().min(1).max(64),
      /** The host-attested triggering Discord identity, retained when the next line has another author. */
      discordUserId: authorId.exactOptional(),
    }),
  )
  .min(1);

/** Host-attested outside work, or an earlier cause the host cannot identify. */
export const FungiWorkOriginSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("outside"), sources: workSources }),
  // Unknown is not member authority. Preserve known bindings if causes mix.
  z.strictObject({
    kind: z.literal("unknown"),
    sources: workSources.exactOptional(),
  }),
]);
/** Host-attested outside work, or an earlier cause the host cannot identify. */
export type FungiWorkOrigin = z.infer<typeof FungiWorkOriginSchema>;

/**
 * A file a host update is about, saved on a Computer. A navigation hint for the
 * person, never file authority.
 */
export const FungiMessageMediaSchema = z.strictObject({
  computerId: identifier,
  path: z.string().min(1).max(4_096),
  format: z.enum(["png", "jpeg", "gif", "webp", "mp3", "mp4"]),
  /** Present when Prints keeps it, so it can be opened there. */
  printId: identifier.exactOptional(),
});
/** A saved file a host update is about. */
export type FungiMessageMedia = z.infer<typeof FungiMessageMediaSchema>;

/**
 * The metadata the host attaches to every prompt and operator line it admits.
 * Shiitake stores it opaquely; the host writes it and Apps read it.
 */
export const FungiMessageMetaSchema = z.strictObject({
  author: FungiAuthorSchema.exactOptional(),
  /**
   * What people read in place of a host update's text, when that text quotes
   * data meant for the model. Only the host writes it, never a sender.
   */
  notice: z.string().min(1).max(4_000).exactOptional(),
  /**
   * The host worded this line, whoever its author names: the member who
   * approved something did not write its outcome. Only the host sets it.
   */
  hostWorded: z.literal(true).exactOptional(),
  /** The saved file a host update is about. Only the host sets it. */
  media: FungiMessageMediaSchema.exactOptional(),
  /** The original outside request survives changes of Agent and Session. */
  workOrigin: FungiWorkOriginSchema.exactOptional(),
  /** Original caller identity when the host translates its request into an owner key. */
  sourceRequestId: identifier.exactOptional(),
  /** Host-admitted delegation path and its inherited abuse bound. */
  delegation: z
    .strictObject({
      ancestors: z.array(identifier).max(8),
      maxDepth: z.number().int().min(1).max(8),
      /** The sender asked to steer the recipient's running turn, not queue behind it. */
      steer: z.literal(true).exactOptional(),
      /** A new recipient Session's objective; false opts out of an automatic goal. */
      goal: z
        .union([z.string().min(1).max(4_000), z.literal(false)])
        .exactOptional(),
      /**
       * Present only on a line the host admitted as an authenticated reply;
       * a line's text never sets it.
       */
      reply: FungiDelegationReplySchema.exactOptional(),
    })
    .exactOptional(),
});
/** The metadata the host attaches to every prompt and operator line it admits. */
export type FungiMessageMeta = z.infer<typeof FungiMessageMetaSchema>;

/** Any JSON value, as Shiitake returns a message's metadata. */
export type MessageMetaValue =
  | string
  | number
  | boolean
  | null
  | readonly MessageMetaValue[]
  | Readonly<{ [key: string]: MessageMetaValue }>;

/** Read trusted work provenance; unreadable metadata never becomes member work. */
export function messageWorkOrigin(
  meta: MessageMetaValue | undefined,
): FungiWorkOrigin | undefined {
  return meta === undefined
    ? undefined
    : FungiMessageMetaSchema.parse(meta).workOrigin;
}

/** Private guidance requires an accepted work id, a private audience and the host's durable member provenance. */
export function mayReceiveMemberGuidance(
  context: Readonly<{
    commandId: string | null | undefined;
    outsideSession: boolean;
    /** Supplied by the durable work reader, which projects missing old rows as unknown. */
    meta: MessageMetaValue | undefined;
  }>,
): boolean {
  return (
    context.commandId != null &&
    !context.outsideSession &&
    messageWorkOrigin(context.meta) === undefined
  );
}

/**
 * Join work inputs without letting a later input erase an outside source.
 * `resume` is only for the host-attested member Resume door, never a steer.
 * It may replace an unknown cause, but never a known outside source.
 */
export function mergeWorkMetadata(
  current: MessageMetaValue | undefined,
  incoming: MessageMetaValue | undefined,
  kind: "steer" | "continuation" | "unknown" | "resume" = "steer",
): FungiMessageMeta | undefined {
  const first =
    current === undefined ? undefined : FungiMessageMetaSchema.parse(current);
  const next =
    incoming === undefined ? undefined : FungiMessageMetaSchema.parse(incoming);
  if (kind === "resume") {
    if (
      first?.author?.kind === "member" &&
      first.author.authority !== undefined &&
      first.workOrigin === undefined &&
      next?.author?.kind !== "channel" &&
      (next?.workOrigin === undefined ||
        (next.workOrigin.kind === "unknown" &&
          next.workOrigin.sources === undefined))
    )
      return first;
    // Keep the outside identity too: a second Resume must not cure it.
    return next ?? { workOrigin: { kind: "unknown" } };
  }
  // Author and request/reply facts describe a line, not all the work it causes.
  const base = kind === "continuation" ? first : (first ?? next);
  const paths = [first?.delegation, next?.delegation].filter(
    (path) => path !== undefined,
  );
  const delegation =
    paths.length === 0
      ? undefined
      : {
          ...base?.delegation,
          ancestors: [...new Set(paths.flatMap((path) => path.ancestors))],
          maxDepth: Math.min(...paths.map((path) => path.maxDepth)),
        };
  const unknown =
    kind === "unknown" ||
    first?.workOrigin?.kind === "unknown" ||
    next?.workOrigin?.kind === "unknown";
  const sources = new Map<
    string,
    NonNullable<FungiWorkOrigin["sources"]>[number]
  >();
  for (const source of [
    ...(first?.workOrigin?.sources ?? []),
    ...(next?.workOrigin?.sources ?? []),
  ]) {
    sources.set(
      JSON.stringify([
        source.provider,
        source.bindingId,
        source.sessionId,
        source.discordUserId,
      ]),
      source,
    );
  }
  if (
    base === undefined &&
    delegation === undefined &&
    sources.size === 0 &&
    !unknown
  )
    return undefined;
  const merged: FungiMessageMeta = { ...base };
  // Both speak of one line. A line that continues earlier work is still that
  // line; running work that it joins is not, nor is work named by nobody.
  if (first === undefined || kind === "steer") {
    delete merged.notice;
    delete merged.hostWorded;
    delete merged.media;
  }
  if (delegation !== undefined) merged.delegation = delegation;
  if (unknown)
    merged.workOrigin =
      sources.size === 0
        ? { kind: "unknown" }
        : { kind: "unknown", sources: [...sources.values()] };
  else if (sources.size > 0)
    merged.workOrigin = { kind: "outside", sources: [...sources.values()] };
  return FungiMessageMetaSchema.parse(merged);
}

/** The author a message's metadata names; none for anything else. */
export function messageAuthor(
  meta: MessageMetaValue | undefined,
): FungiAuthor | undefined {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.author : undefined;
}

/**
 * Whose words a line brings into its Session, by author key: null when the host
 * worded it, "unknown" when its metadata names nobody.
 */
export function messageWriter(
  meta: MessageMetaValue | undefined,
): string | null {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  if (!parsed.success || parsed.data.author === undefined) return "unknown";
  return parsed.data.hostWorded === true ? null : authorKey(parsed.data.author);
}

function hostWorded(meta: MessageMetaValue | undefined): boolean {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success && parsed.data.hostWorded === true;
}

/**
 * The metadata of a line the host words in an Agent's own name, in that
 * Agent's own chat.
 */
export function agentLineMeta(agent: Readonly<{ id: string; name: string }>) {
  return {
    author: { kind: "agent", id: agent.id, name: agent.name },
    hostWorded: true,
  } satisfies { author: FungiAuthor; hostWorded: true };
}

/** Whether this Agent itself is the author of a line in its own chat. */
export function isAgentLine(
  meta: MessageMetaValue | undefined,
  agentId: string | undefined,
): boolean {
  const author = messageAuthor(meta);
  return author?.kind === "agent" && author.id === agentId;
}

/** What people read in place of a host update's text; none for other lines. */
export function messageNotice(
  meta: MessageMetaValue | undefined,
): string | undefined {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.notice : undefined;
}

/** The saved file a host update is about; none for other lines. */
export function messageMedia(
  meta: MessageMetaValue | undefined,
): FungiMessageMedia | undefined {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.media : undefined;
}

/**
 * The author a timeline shows for one message: a collision-free identity, the
 * name, and `agent` only for another Agent's line. Presentation, never authority.
 */
export function messageDisplayAuthor(
  meta: MessageMetaValue | undefined,
): Readonly<{ id: string; name: string; kind?: "agent" }> | undefined {
  const author = messageAuthor(meta);
  // An Agent's own line, worded by its host, reads like any of its replies.
  if (author === undefined || (author.kind === "agent" && hostWorded(meta)))
    return undefined;
  const shown = { id: authorKey(author), name: author.name };
  return author.kind === "agent" ? { ...shown, kind: "agent" } : shown;
}

/**
 * The authenticated delegation reply a message's metadata carries; none for
 * any other line, including text that merely looks like a reply.
 */
export function messageDelegationReply(
  meta: MessageMetaValue | undefined,
): FungiDelegationReply | undefined {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.delegation?.reply : undefined;
}

/** The metadata the host attaches for one authenticated author, as JSON. */
export type AuthorMeta = Readonly<{
  author: FungiAuthor;
}>;

/** The metadata the host attaches for one authenticated author. */
export function authorMeta(author: FungiAuthor): AuthorMeta {
  return { author: { ...author } };
}
