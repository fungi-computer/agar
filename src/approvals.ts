import * as Schema from "effect/Schema";
import * as z from "zod";
import {
  ApprovalViewSchema,
  ApprovalRefusalSchema,
  AutoApproveInputSchema,
  FullAccessStateSchema,
  type Approvals,
} from "@fungi.computer/approvals";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";

export type { Approvals } from "@fungi.computer/approvals";

const refusal = ApprovalRefusalSchema;
/**
 * The canonical bounded approval page returned to Apps.
 * A withdrawn request did not run: withdrawalCause records whether its owner
 * restarted or its call ended. Withdrawal is neither a person's denial nor a
 * deadline expiry, and a prior approval does not mean the action ran.
 */
export const approvalPageSchema = Schema.Struct({
  items: Schema.Array(ApprovalViewSchema),
  nextCursor: Schema.NullOr(Schema.String),
});
/** A revision-pinned approval decision or its native refusal. */
export const approvalAnswerResultSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("answered"), view: ApprovalViewSchema }),
  refusal,
]);
/** A persisted approval family rule or its native refusal. */
export const approvalPolicyResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("updated"),
    rule: AutoApproveInputSchema,
  }),
  refusal,
]);

/** One Agent's Full access after a change, or the native refusal. */
export const fullAccessResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("updated"),
    state: FullAccessStateSchema,
  }),
  refusal,
]);

// Match the existing storage/Agent capability adapters: the maintained RPC
// helpers bind native stub receivers, decode data and release result envelopes.
const data = <A>(schema: Schema.Codec<A, unknown>) =>
  rpcDataSchema(
    z
      .unknown()
      .transform((value) =>
        Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(value),
      ),
  );

/** Member-bound approval view. Authentication and current rights belong to the host. */
export const approvals: CapabilityContract<Approvals> = defineCapability(
  "approvals",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      list: rpcMethod(data(approvalPageSchema)),
      get: rpcMethod(data(Schema.NullOr(ApprovalViewSchema))),
      answer: rpcMethod(data(approvalAnswerResultSchema)),
      setAutoApprove: rpcMethod(data(approvalPolicyResultSchema)),
      getFullAccess: rpcMethod(data(FullAccessStateSchema)),
      setFullAccess: rpcMethod(data(fullAccessResultSchema)),
    }),
  ),
);
