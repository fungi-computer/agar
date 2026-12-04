import type { AppRoot } from "../root.js";

/** The App-owned identity and grants needed by the query integration. */
export type QueryApp = Pick<AppRoot, "identity" | "context" | "capabilities">;
/** Private cache metadata shared by generic queries and the inbox hook. */
export const scopes = new WeakMap<
  object,
  {
    readonly app: QueryApp;
    readonly available: () => boolean;
  }
>();

/** Attach grant lifetime metadata without exposing the App in cache keys. */
export function scopeMeta(app: QueryApp | null, available: () => boolean) {
  const meta = {};
  if (app) scopes.set(meta, { app, available });
  return meta;
}
