import * as z from "zod";

const authorName = z.string().min(1).max(128);
const authorId = z.string().min(1).max(256);

/** A signed-in Team member; `id` is their bare member id. */
const memberAuthorSchema = z.strictObject({
  kind: z.literal("member"),
  id: authorId,
  name: authorName,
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

/**
 * A delegated Agent's reply as the admitting host authenticated it against the
 * mail it sent. `commandId` is the replying Session's accepted command, the
 * same id as the sender's `agents.send` receipt.
 */
export const FungiDelegationReplySchema = z.lazy(() =>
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
    diagnostic: z.string().min(1).max(200).optional(),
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
      .optional(),
  }),
);
/** A delegated Agent's reply as the admitting host authenticated it. */
export type FungiDelegationReply = z.infer<typeof FungiDelegationReplySchema>;

/**
 * The metadata the host attaches to every prompt and operator line it admits.
 * Shiitake stores it opaquely; the host writes it and Apps read it.
 */
export const FungiMessageMetaSchema = z.strictObject({
  author: FungiAuthorSchema.optional(),
  /** Original caller identity when the host translates its request into an owner key. */
  sourceRequestId: identifier.optional(),
  /** Host-admitted delegation path and its inherited abuse bound. */
  delegation: z
    .strictObject({
      ancestors: z.array(identifier).max(8),
      maxDepth: z.number().int().min(1).max(8),
      /** The sender asked to steer the recipient's running turn, not queue behind it. */
      steer: z.literal(true).optional(),
      /** A new recipient Session's objective; false opts out of an automatic goal. */
      goal: z
        .union([z.string().min(1).max(4_000), z.literal(false)])
        .optional(),
      /**
       * Present only on a line the host admitted as an authenticated reply;
       * a line's text never sets it.
       */
      reply: FungiDelegationReplySchema.optional(),
    })
    .optional(),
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

/** The author a message's metadata names; none for anything else. */
export function messageAuthor(
  meta: MessageMetaValue | undefined,
): FungiAuthor | undefined {
  const parsed = FungiMessageMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.author : undefined;
}

/**
 * The author a timeline shows for one message: a collision-free identity, the
 * name, and `agent` only for another Agent's line. Presentation, never authority.
 */
export function messageDisplayAuthor(
  meta: MessageMetaValue | undefined,
): Readonly<{ id: string; name: string; kind?: "agent" }> | undefined {
  const author = messageAuthor(meta);
  if (author === undefined) return undefined;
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
