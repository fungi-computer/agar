import * as z from "zod";
import type { AppGitPushFact } from "./git.js";

/**
 * The rules for building an App from a project's main, used by every host.
 * A host decides who may build and where; which commit counts is decided here.
 */

/** What a build ends with once main has moved past its commit. */
export const replacedByNewerVersion = "Replaced by a newer version.";

/** The main commit a push made, as a source revision; null when it made none. */
export function pushedMainRevision(
  fact: Pick<AppGitPushFact, "updates">,
): string | null {
  const update = fact.updates.find(
    (row) =>
      row.ref === "refs/heads/main" &&
      row.after !== "0".repeat(40) &&
      row.before !== row.after,
  );
  return update === undefined ? null : `git:${update.after}`;
}

/**
 * Whether a commit may still be built or installed: only main's newest one is.
 * Ask with main read now, before the build and again directly before installing.
 */
export function isNewestMain(
  sourceRevision: string,
  main: string | null,
): boolean {
  return main !== null && main === sourceRevision;
}

const text = z.string().min(1).max(256);
/** How far one version has come. */
export const buildOnMergeStepSchema = z.enum([
  "waiting",
  "queued",
  "building",
  "checking",
  "installing",
  "installed",
  "needs-permission",
  "failed",
  "replaced",
  "stopped",
]);
/** One stored step of a version on its way from main to the installed App. */
export type BuildOnMergeStep = z.output<typeof buildOnMergeStepSchema>;
/** How every page shows a step: the words, and the mark beside them. */
export const buildOnMergeLooks = {
  waiting: { glyph: "ring", tone: "warning", label: "Waiting for approval" },
  queued: { glyph: "arc", tone: "info", label: "Starting" },
  building: { glyph: "arc", tone: "info", label: "Building" },
  checking: { glyph: "arc", tone: "info", label: "Checking" },
  installing: { glyph: "arc", tone: "info", label: "Installing" },
  installed: { glyph: "check", tone: "success", label: "Installed" },
  "needs-permission": {
    glyph: "ring",
    tone: "warning",
    label: "Asks for more access",
  },
  failed: { glyph: "cross", tone: "error", label: "Not installed" },
  replaced: {
    glyph: "ring",
    tone: "neutral",
    label: "Replaced by a newer version",
  },
  stopped: { glyph: "cross", tone: "error", label: "Stopped" },
} as const satisfies Record<
  BuildOnMergeStep,
  Readonly<{ glyph: string; tone: string; label: string }>
>;
const buildOnMergeRunSchema = z.object({
  sourceRevision: z.string().regex(/^git:[0-9a-f]{40}$/),
  step: buildOnMergeStepSchema,
  /** Who or what brought the version, in words. */
  cause: text,
  /** Why it ended without being installed, in the builder's own words. */
  reason: z.string().max(4_000).nullable(),
  startedAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
/** One project's build on merge, as its page shows it. */
export const buildOnMergeViewSchema = z.object({
  /** The host's own page, where a person turns it on, builds or publishes. */
  manageUrl: z.url().max(2_048),
  link: z
    .object({
      appName: text,
      computerName: text,
      enabledBy: text,
      run: buildOnMergeRunSchema.nullable(),
      /** A newer version that starts when the running one has ended. */
      next: buildOnMergeRunSchema.nullable(),
      /** The App's public address still shows an older version than installed. */
      publicAddressBehind: z.boolean(),
    })
    .nullable(),
});
/** What a project page reads to show its build on merge. */
export type BuildOnMergeView = z.output<typeof buildOnMergeViewSchema>;
/** The host's answer to that page: the view, or why it cannot give it. */
export const buildOnMergeReplySchema = z.union([
  buildOnMergeViewSchema,
  z.object({ error: z.string().min(1) }),
]);
