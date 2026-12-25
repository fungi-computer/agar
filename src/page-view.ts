import * as z from "zod";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
  rpcVoid,
} from "./internal/rpc-contract.js";

const inset = z.number().min(0).max(100_000);

/** How far a page stays from each edge of the App, in the App's own pixels. */
export const pageInsetsSchema = z.strictObject({
  top: inset,
  right: inset,
  bottom: inset,
  left: inset,
});
export type PageInsets = z.output<typeof pageInsetsSchema>;

/** Two pages at most, so that two versions can stand side by side. */
export const pagePaneSchema = z.enum(["first", "second"]);
export type PagePane = z.output<typeof pagePaneSchema>;

export const pagePlaceSchema = z.strictObject({
  pane: pagePaneSchema,
  insets: pageInsetsSchema,
});
export type PagePlace = z.output<typeof pagePlaceSchema>;

export const pageShowSchema = z.strictObject({
  pageId: z.string().min(1).max(256),
  /** Null shows the page as it is now; a number, that older version. */
  version: z.number().int().positive().nullable(),
  ...pagePlaceSchema.shape,
});
export type PageShow = z.output<typeof pageShowSchema>;

/**
 * Why a page is not shown. `deleted`: the page is gone; `version_missing`: only
 * that version is; `own_code`: it runs server code, so it opens in its own tab;
 * `denied`: this person or App may not see it now; `closed`: its short-lived
 * address ran out, so open it again; `took_keyboard`: it kept taking the
 * keyboard while the person worked elsewhere.
 */
export const pageRefusalSchema = z.enum([
  "deleted",
  "version_missing",
  "own_code",
  "denied",
  "closed",
  "took_keyboard",
]);
export type PageRefusal = z.output<typeof pageRefusalSchema>;

export const shownPageSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("shown"),
    title: z.string(),
    /** Null for a page from before versions. */
    version: z.number().int().positive().nullable(),
  }),
  z.strictObject({ kind: z.literal("refused"), reason: pageRefusalSchema }),
]);
export type ShownPage = z.output<typeof shownPageSchema>;

/**
 * Show the Team's pages inside this App's window. The App names the page
 * and leaves room for it; the host asks each time whether the person may see
 * it, finds its address and places its frame. The App never learns the address
 * and cannot talk to the page.
 *
 * The page lies above everything the App draws, so keep that room empty. A host
 * gives this handle to an App that may read pages (`pages.read`).
 */
export type PageViewCapability = Readonly<{
  /** Show a page in place of that pane's last one; answers once it loaded. */
  show(input: PageShow): Promise<ShownPage>;
  /** Move a pane after the App's own layout changed. */
  place(input: PagePlace): Promise<void>;
  /** Take a pane's page away. */
  hide(pane: PagePane): Promise<void>;
  /**
   * Answers when the host takes that pane's page away, and why. Null when the App
   * hid or replaced it itself.
   */
  ended(pane: PagePane): Promise<PageRefusal | null>;
}>;

export const pagesView: CapabilityContract<PageViewCapability> =
  defineCapability(
    "pages.view",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        show: rpcMethod(rpcDataSchema(shownPageSchema)),
        place: rpcVoid,
        hide: rpcVoid,
        ended: rpcMethod(rpcDataSchema(pageRefusalSchema.nullable())),
      }),
    ),
  );
