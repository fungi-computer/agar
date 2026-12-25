import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
/** One thing a key may do, and to what. */
const keyGrantSchema = z.strictObject({
  /** The permission's name, as the host's own list gives it. */
  capability: id,
  targets: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("all") }),
    z.strictObject({
      kind: z.literal("selected"),
      ids: z.array(id).min(1).max(1_024),
    }),
  ]),
});
/** Repeating a change under the same id repeats its answer, not the change. */
const requestId = z.string().min(1).max(112);
const time = z.number().int().nonnegative();

/** One API key as a page may show it: never the key itself. */
export const apiKeySchema = z.object({
  keyId: id,
  name: z.string(),
  /** Empty when the host can't read back what the key may do. */
  grants: z.array(keyGrantSchema),
  /** Goes up with every change to what the key may do. */
  grantVersion: z.number().int().positive(),
  expiresAt: time.nullable(),
  revokedAt: time.nullable(),
  lastUsedAt: time.nullable(),
  createdAt: time,
  /** What this person may change; a host that leaves it out allows both. */
  access: z.object({ grants: z.boolean(), revoke: z.boolean() }).optional(),
});

const changed = z.object({
  key: apiKeySchema,
  /** How far the change has reached whatever still used the old access. */
  delivery: z.object({
    state: z.enum(["unaffected", "pending", "applied", "expired"]),
    outstanding: z.number().int().nonnegative(),
  }),
});

/** What the API keys page asks its host for. */
export const keysActions = {
  /** Every key, without the key itself. */
  list: settingsRead(
    "keys.list",
    noInput,
    z.object({ keys: z.array(apiKeySchema) }),
  ),
  /** What a key can do here, in the host's words, to read the list with. */
  options: settingsRead(
    "keys.options",
    noInput,
    z.object({
      permissions: z.array(
        z.object({
          capability: id,
          label: z.string(),
          /** What it can be limited to; null when it can't be limited. */
          targets: z.array(z.object({ id, name: z.string() })).nullable(),
        }),
      ),
    }),
  ),
  /**
   * Change what a key may do. More access makes a key more powerful, so the
   * host shows the form itself, filled with what the key may do now.
   */
  changeAccess: settingsQuestion(
    "keys.change-access",
    z.strictObject({ keyId: id }),
  ),
  /** End a key for good. */
  revoke: settingsChange(
    "keys.revoke",
    z.strictObject({ requestId, keyId: id }),
    changed,
  ),
  /**
   * Make a key. The host's own form asks for its name, what it may do and when
   * it ends, and shows the key once.
   */
  create: settingsQuestion(
    "keys.create",
    noInput,
    // The key itself is shown in the host's window and nowhere else.
    z.object({ keyId: id, name: z.string() }),
  ),
};
