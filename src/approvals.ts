import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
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
// Strict, unlike those: a field this App does not know may say that a request
// asks for more, and the person must not answer a card that leaves it out.
const data = <A>(schema: Schema.Codec<A, unknown>) =>
  rpcDataSchema(
    z
      .unknown()
      .transform((value) =>
        Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(value),
      ),
  );

const decodeAnswer = Schema.decodeUnknownSync(approvalAnswerResultSchema);
const decodeWholeAnswer = Schema.decodeUnknownSync(approvalAnswerResultSchema, {
  onExcessProperty: "error",
});
/**
 * The result of an answer. The host has recorded the decision by now, so a field
 * this App does not know is dropped: refusing the result would tell the person
 * that a recorded decision failed. A request that still waits is a card to
 * answer again, and that one must be read in full.
 */
const answerResult = rpcDataSchema(
  z.unknown().transform((value) => {
    const result = decodeAnswer(value);
    return result.kind === "answered" &&
      (result.view.record.state === "pending" ||
        result.view.record.state === "requested")
      ? decodeWholeAnswer(value)
      : result;
  }),
);

const refusesInput = z.object({ code: z.literal("INVALID_ARGUMENT") });

/**
 * Ask with what this App can read, and once more as before when the host does
 * not know that field. An App can be newer than its host: `install-apps` builds
 * the current App for whatever Oyster it meets, and a host up to 0.163 refuses
 * such a field before it does anything.
 */
async function orAsBefore<Input extends object, Output>(
  ask: (input: Input) => Promise<Output>,
  input: Input,
  ...before: Input[]
): Promise<Output> {
  let current = input;
  for (const earlier of before) {
    if (Object.keys(earlier).length === Object.keys(current).length) continue;
    try {
      return await ask(current);
    } catch (cause) {
      if (!refusesInput.safeParse(cause).success) throw cause;
    }
    current = earlier;
  }
  return ask(current);
}

function forEarlierHost(host: Approvals): Approvals {
  return {
    ...host,
    list: (input) =>
      orAsBefore(
        (asked) => host.list(asked),
        input,
        Struct.omit(input, ["readsPrice"]),
        Struct.omit(input, ["readsPrice", "readsFingerprint"]),
      ),
    get: (input) =>
      orAsBefore(
        (asked) => host.get(asked),
        input,
        Struct.omit(input, ["readsPrice"]),
        Struct.omit(input, ["readsPrice", "readsFingerprint"]),
      ),
    getFullAccess: (input) =>
      orAsBefore(
        (asked) => host.getFullAccess(asked),
        input,
        Struct.omit(input, ["readsRuleDetails"]),
      ),
    setFullAccess: (input) =>
      orAsBefore(
        (asked) => host.setFullAccess(asked),
        input,
        Struct.omit(input, ["readsRuleDetails"]),
      ),
  };
}

/** Member-bound approval view. Authentication and current rights belong to the host. */
export const approvals: CapabilityContract<Approvals> = defineCapability(
  "approvals",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      list: rpcMethod(data(approvalPageSchema)),
      get: rpcMethod(data(Schema.NullOr(ApprovalViewSchema))),
      answer: rpcMethod(answerResult),
      setAutoApprove: rpcMethod(data(approvalPolicyResultSchema)),
      getFullAccess: rpcMethod(data(FullAccessStateSchema)),
      setFullAccess: rpcMethod(data(fullAccessResultSchema)),
    }).transform(forEarlierHost),
  ),
);
