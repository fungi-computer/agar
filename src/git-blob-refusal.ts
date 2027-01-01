/** The small blob-refusal codec shared with the host-generated guest facade. */
import * as z from "zod/mini";

/** The signed blob reader rejected the reply before transferring its body. */
export class AppGitBlobTooLargeError extends Error {
  override readonly name = "AppGitBlobTooLargeError";
  constructor(readonly byteLength: number) {
    super("Git blob is too large to show");
  }
}

/** Recognize the host facade's independently bundled Error, never its message. */
export const appGitBlobTooLargeErrorSchema = z.object({
  name: z.literal("AppGitBlobTooLargeError"),
  byteLength: z.int().check(z.gte(1)),
});
/** The measured refusal shared by native Git and the loaded-App frame reply. */
export const appGitBlobTooLargeResultSchema = z.strictObject({
  kind: z.literal("blob_too_large"),
  byteLength: z.int().check(z.gte(1)),
});
/** One measured blob-size refusal; no blob bytes or provider contents. */
export type AppGitBlobTooLargeResult = z.output<
  typeof appGitBlobTooLargeResultSchema
>;
