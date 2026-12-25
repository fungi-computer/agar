import type { AppRole } from "@fungi.computer/puffball";
import * as z from "zod";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
  rpcVoid,
} from "./internal/rpc-contract.js";

/** The App role this contract serves. */
export const pagesRole = "pages" satisfies AppRole;

const identity = z.string().min(1).max(256);
const time = z.iso.datetime();
const versionNumber = z.number().int().positive();

/** Longest title an Agent or person may give a page. */
export const pageTitleLength = 120;
/** Longest "what changed" note of one version. */
export const pageChangeLength = 500;

/**
 * Who may open a page: `member` is only the person who asked for it, `private`
 * is their Team, `unlisted` anyone with its share link, and `public` anyone.
 */
export const pageVisibilitySchema = z.enum([
  "member",
  "private",
  "unlisted",
  "public",
]);
export type PageVisibility = z.output<typeof pageVisibilitySchema>;

/** An Agent or a person of this Team. The name is null once they have left. */
export const pageMakerSchema = z.strictObject({
  kind: z.enum(["agent", "member"]),
  id: identity,
  name: z.string().min(1).max(256).nullable(),
});
export type PageMaker = z.output<typeof pageMakerSchema>;

/** The conversation a version was made in; Grove opens it from these two ids. */
export const pageConversationSchema = z.strictObject({
  agentId: identity,
  sessionId: identity,
});
export type PageConversation = z.output<typeof pageConversationSchema>;

/**
 * One version. Numbers start at 1 and never repeat or disappear. Going back
 * adds a version whose `wentBackTo` names the older one it shows again.
 */
export const pageVersionSchema = z.strictObject({
  number: versionNumber,
  by: pageMakerSchema,
  /** What the maker said changed; null when they said nothing. */
  changed: z.string().min(1).max(pageChangeLength).nullable(),
  wentBackTo: versionNumber.nullable(),
  at: time,
  conversation: pageConversationSchema.nullable(),
  /** `static` is files only; a `worker` runs code of its own on the server. */
  kind: z.enum(["static", "worker"]),
});
export type PageVersion = z.output<typeof pageVersionSchema>;

/**
 * What happened to the newest attempt to publish the page, when it is not live
 * yet. A failed one leaves the live version as it was; `reason` says why in
 * plain words.
 */
export const pageUpdateSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("working"),
    by: pageMakerSchema,
    at: time,
  }),
  z.strictObject({
    kind: z.literal("failed"),
    by: pageMakerSchema,
    at: time,
    reason: z.string().min(1).max(1000),
  }),
]);
export type PageUpdate = z.output<typeof pageUpdateSchema>;

/** One page as the list and its header show it. */
export const pageSchema = z.strictObject({
  pageId: identity,
  /** The Agent's own name for the page; it publishes under it again. */
  name: identity,
  title: z.string().min(1).max(pageTitleLength),
  /** The live version's address: the share link when `visibility` is unlisted. */
  url: z.url(),
  visibility: pageVisibilitySchema,
  /**
   * Whether the person looking asked an Agent for this page. Only they may set
   * it to `member`; nobody else ever sees such a page.
   */
  askedByYou: z.boolean(),
  /**
   * Who made the first version, and when. Null for a page from before versions
   * were kept: nobody noted it.
   */
  madeBy: pageMakerSchema.nullable(),
  madeAt: time.nullable(),
  /** Whether it can be opened now; false until its first publishing succeeds. */
  open: z.boolean(),
  /**
   * The version people see now; its maker is who changed the page last. Null
   * while `open` is false, and for an open page from before versions were
   * kept: its versions start with the next update.
   */
  live: pageVersionSchema.nullable(),
  /** Null when the newest attempt is the live version. */
  update: pageUpdateSchema.nullable(),
});
export type Page = z.output<typeof pageSchema>;

/** Every page of the Team, the last changed first. */
export const pageListSchema = z.strictObject({
  pages: z.array(pageSchema),
  /**
   * How many Sites the plan includes; versions never count. Null when the plan
   * has no number or could not be read.
   */
  limit: z.number().int().nonnegative().nullable(),
  /**
   * Pages that only a member who has left could open, for whoever may delete
   * them; empty for anyone else. Nobody can see what they are.
   */
  leftBehind: z.array(
    z.strictObject({ pageId: identity, madeAt: time.nullable() }),
  ),
});
export type PageList = z.output<typeof pageListSchema>;

/** One file that differs between two versions. */
export const pageFileChangeSchema = z.strictObject({
  path: z.string().min(1).max(4096),
  change: z.enum(["added", "changed", "removed"]),
  /**
   * The words a reader sees, line by line, for an HTML or text file. Null for
   * anything else, and for a file too large or too different to compare. An empty list means that
   * the words are the same: only its looks or its code changed.
   */
  words: z
    .array(
      z.strictObject({
        kind: z.enum(["same", "added", "removed"]),
        text: z.string(),
      }),
    )
    .nullable(),
});
export type PageFileChange = z.output<typeof pageFileChangeSchema>;

/** What is different in `to`, seen from `from`. */
export const pageComparisonSchema = z.strictObject({
  from: versionNumber,
  to: versionNumber,
  files: z.array(pageFileChangeSchema),
});
export type PageComparison = z.output<typeof pageComparisonSchema>;

/** `requestId` names one intent: send the same one again only to retry it. */
export type PageAction = Readonly<{ pageId: string; requestId: string }>;

const decoded = <T>(schema: z.ZodType<T>) =>
  rpcMethod(
    rpcDataSchema(z.unknown().transform((value) => schema.parse(value))),
  );

/**
 * See the Team's pages. A refusal is an AppError whose message says why in
 * plain words; show it as it is.
 */
export const pagesRead: CapabilityContract<{
  /** Every page of the Team. */
  list(): Promise<PageList>;
  /** One page as it is now. */
  read(pageId: string): Promise<Page>;
  /**
   * Every version, newest first; the first one is live. Empty while the page
   * has none (see `Page.live`).
   */
  versions(pageId: string): Promise<readonly PageVersion[]>;
  /** What changed between two versions of one page. */
  compare(
    input: Readonly<{ pageId: string; from: number; to: number }>,
  ): Promise<PageComparison>;
}> = defineCapability(
  "pages.read",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      list: decoded(pageListSchema),
      read: decoded(pageSchema),
      versions: decoded(z.array(pageVersionSchema)),
      compare: decoded(pageComparisonSchema),
    }),
  ),
);

/**
 * Change the Team's pages as the person using the App. The host asks what that
 * person may do on every call. When the page changed since the App read it, the
 * call is refused: read it again and let the person decide again.
 */
export const pagesManage: CapabilityContract<{
  /**
   * Show an older version again, as a new version at the top. `live` is the
   * version the person saw as live.
   */
  goBack(
    input: PageAction & Readonly<{ version: number; live: number }>,
  ): Promise<Page>;
  /** Change who may open the page. `from` is what the person saw. */
  setVisibility(
    input: PageAction &
      Readonly<{ from: PageVisibility; visibility: PageVisibility }>,
  ): Promise<Page>;
  /** Replace the share link of an unlisted page; the old link stops at once. */
  replaceLink(input: PageAction): Promise<Page>;
  /**
   * Delete the page for everyone. Its name stays taken, and its files and
   * versions are removed after seven days.
   */
  delete(input: PageAction): Promise<void>;
}> = defineCapability(
  "pages.manage",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      goBack: decoded(pageSchema),
      setVisibility: decoded(pageSchema),
      replaceLink: decoded(pageSchema),
      delete: rpcVoid,
    }),
  ),
);
