import * as Schema from "effect/Schema";
import {
  appStorageScopes,
  appStorageKeyNameSchema,
} from "@fungi.computer/puffball/app";
export { appStorageKeyNameSchema };
/**
 * Storage error codes the host and client agree on: invalid input, an
 * undeclared key, a scope this App never declared, a member-only action
 * tried without a member, a value or quota that is too large, a write
 * conflict, or a transient host failure.
 */
export const appStorageErrorCodes = [
  "invalid",
  "undeclared_key",
  "scope_not_declared",
  "owner_required",
  "too_large",
  "quota_exceeded",
  "conflict",
  "unavailable",
] as const;
/** Validates that a value is one of the known storage error codes. */
export const appStorageErrorCodeSchema = Schema.Literals(appStorageErrorCodes);
/**
 * Thrown by the storage client when a read, write, reset, or watch is
 * rejected by the host; `code` identifies why. When the host said more, such
 * as the size of a full store, `message` is that sentence for a person.
 */
export class AppStorageError extends Error {
  constructor(
    readonly code: typeof appStorageErrorCodeSchema.Type,
    options?: ErrorOptions & Readonly<{ message?: string | undefined }>,
  ) {
    super(options?.message ?? code, options);
  }
  /** This refusal as a host sends it, with its sentence when it has one. */
  get rejection(): Readonly<{
    kind: "rejected";
    code: AppStorageError["code"];
    message?: string;
  }> {
    return this.message === this.code
      ? { kind: "rejected", code: this.code }
      : { kind: "rejected", code: this.code, message: this.message };
  }
}
const revision = Schema.Int.check(Schema.isGreaterThan(0));
const layer = Schema.Struct({ value: Schema.Json, revision });
/**
 * Validates the resolved shape of a storage key: its merged value, which
 * layer it came from, the raw team and member layers it was merged from,
 * and whether this App may write to the team layer.
 */
export const resolvedAppStorageSchema = Schema.Struct({
  value: Schema.Json,
  source: Schema.Literals(["member", "team", "none"]),
  team: Schema.NullOr(layer),
  member: Schema.NullOr(layer),
  canWriteTeam: Schema.Boolean,
});
/**
 * The resolved value for a storage key, as returned by `read`: the merged
 * value, which layer it came from, the raw team/member layers, and whether
 * this App may write to the team layer.
 */
export type ResolvedAppStorage = typeof resolvedAppStorageSchema.Type;
const mutation = {
  key: appStorageKeyNameSchema,
  scope: Schema.Literals(appStorageScopes),
  basedOn: Schema.NullOr(revision),
};
const writeId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(128),
);
/**
 * Validates a write request: the key, scope, value to store, and the
 * expected revision of that layer (`null` requires the layer to be absent).
 *
 * A writer that sends again before an earlier write was answered cannot know
 * that write's revision. It names the earlier write instead: `follows` also
 * accepts the write while the layer still holds what the same member's
 * `writeId` of that name stored.
 */
export const appStorageWriteSchema = Schema.Struct({
  ...mutation,
  value: Schema.Json,
  /** The writer's own unguessable name for this write. */
  writeId: Schema.optionalKey(writeId),
  /** The `writeId` of the writer's earlier write that this one replaces. */
  follows: Schema.optionalKey(writeId),
});
/**
 * Validates a reset request: the key, scope, and the revision it's
 * conditioned on (`null` requires the layer to be absent).
 */
export const appStorageResetSchema = Schema.Struct(mutation);
/** A validated write request for one storage key. */
export type AppStorageWrite = typeof appStorageWriteSchema.Type;
/** A validated reset request for one storage key. */
export type AppStorageReset = typeof appStorageResetSchema.Type;
/**
 * Validates a claim request: the key, scope and the value to store only if
 * that layer is still absent.
 */
export const appStorageClaimSchema = Schema.Struct({
  key: appStorageKeyNameSchema,
  scope: Schema.Literals(appStorageScopes),
  value: Schema.Json,
});
/** A validated claim request for one storage key. */
export type AppStorageClaim = typeof appStorageClaimSchema.Type;
/**
 * Validates a claim's outcome: the layer's value and revision after the
 * claim, and whether this call's value was the one stored (`claimed`) or an
 * earlier writer's value was already there.
 */
export const appStorageClaimedSchema = Schema.Struct({
  value: Schema.Json,
  revision,
  claimed: Schema.Boolean,
});
/** The layer a claim settled on, and whether this call stored it. */
export type AppStorageClaimed = typeof appStorageClaimedSchema.Type;

/** Validates a bare revision number returned after a write or reset. */
export const appStorageRevisionSchema = Schema.Struct({ revision });
/**
 * Validates a change-event payload pushed when a storage key's value
 * changes, naming the App, key, scope, and resulting revision.
 */
export const appStorageEventSchema = Schema.Struct({
  appId: Schema.String,
  key: appStorageKeyNameSchema,
  scope: Schema.Literals(appStorageScopes),
  revision,
});
/**
 * A change-event payload identifying which App, key, scope, and
 * resulting revision changed.
 */
export type AppStorageEvent = typeof appStorageEventSchema.Type;
/**
 * The wire-level outcome of a storage operation: either an accepted
 * value or a rejection carrying an {@link AppStorageError} code.
 */
export type AppStorageResult<A> =
  Readonly<{ kind: "accepted"; value: A }> | AppStorageError["rejection"];
const rejectedSchema = Schema.Struct({
  kind: Schema.Literal("rejected"),
  code: appStorageErrorCodeSchema,
  message: Schema.optionalKey(Schema.String),
});
/**
 * Validates the wire result of a read: either an accepted resolved
 * value or a rejection code.
 */
export const appStorageReadResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("accepted"),
    value: resolvedAppStorageSchema,
  }),
  rejectedSchema,
]);
/**
 * Validates the wire result of a write or reset: either an accepted
 * revision or a rejection code.
 */
export const appStorageMutationResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("accepted"),
    value: appStorageRevisionSchema,
  }),
  rejectedSchema,
]);
/**
 * Validates the wire result of a claim: either the accepted settled layer
 * or a rejection code. A layer that already exists is accepted, never a
 * `conflict`.
 */
export const appStorageClaimResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("accepted"),
    value: appStorageClaimedSchema,
  }),
  rejectedSchema,
]);

const brokerRefusal = Schema.Struct({ error: Schema.String });
/** The read result at a host broker, retaining its existing admission/failure reply. */
export const appStorageBrokerReadResultSchema = Schema.Union([
  appStorageReadResultSchema,
  brokerRefusal,
]);
/** The shared write/reset result at a host broker, including its existing failure reply. */
export const appStorageBrokerMutationResultSchema = Schema.Union([
  appStorageMutationResultSchema,
  brokerRefusal,
]);
