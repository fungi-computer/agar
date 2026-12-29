import * as z from "zod";
import {
  AppError,
  appErrorCodes,
  appBodySizeSchema,
  appFailureReasons,
  appFailureWireSchema,
  appErrorData,
  toAppError,
  isHostOwnedReason,
  refusalWordsSchema,
  type AppFailureWire,
} from "./failure-core.js";
import { requestTooLarge } from "./request-too-large.js";

const prefix = "app-failure:";
const rpcSchema = () =>
  z
    .string()
    .max(2048)
    .refine((text) => new TextEncoder().encode(text).byteLength <= 2048)
    .startsWith(prefix)
    .transform((text, context): AppFailureWire => {
      try {
        return appFailureWireSchema.parse(
          JSON.parse(text.slice(prefix.length)),
        );
      } catch {
        context.addIssue({
          code: "custom",
          message: "Invalid failure JSON",
          input: undefined,
        });
        return z.NEVER;
      }
    });

/**
 * Encode the common record for the platform message-only transport. Any App
 * backend can call this, so it refuses the reasons only a host may state:
 * a guest cannot claim a door refusal, an approval decision or our bug.
 */
export function encodeRpcFailure(failure: AppFailureWire): Error {
  const value = appFailureWireSchema.parse(failure);
  if (isHostOwnedReason(value.reason))
    throw new RangeError(`Only a host may state ${value.reason}`);
  const message = prefix + JSON.stringify(value);
  if (new TextEncoder().encode(message).byteLength > 2048)
    throw new RangeError("Failure envelope exceeds 2 KiB");
  return new Error(message);
}

/**
 * Decode an App failure that crossed RPC. A host-owned reason is never read
 * from this envelope: anyone can write its text, so it states no host decision.
 */
export function decodeRpcFailure(cause: unknown): AppFailureWire | null {
  if (!(cause instanceof Error)) return null;
  const parsed = rpcSchema().safeParse(cause.message);
  return parsed.success && !isHostOwnedReason(parsed.data.reason)
    ? parsed.data
    : null;
}

function nativeAppErrorSchema() {
  const fields = appFailureWireSchema.unwrap().options[0].unwrap().shape;
  return z.object({
    code: z.enum(appErrorCodes),
    retryable: z.boolean(),
    reason: z.enum(appFailureReasons).optional(),
    ref: fields.ref,
    where: fields.where,
    need: fields.need,
    detail: fields.detail,
    size: appBodySizeSchema.optional().catch(undefined),
  });
}
/** Restore native RPC metadata only at an owned App binding, never from guest text. */
export function restoreAppError(cause: unknown): AppError | undefined {
  if (cause instanceof AppError) return cause;
  const encoded = decodeRpcFailure(cause);
  if (encoded !== null) return toAppError(encoded);
  if (!(cause instanceof Error)) return undefined;
  const parsed = nativeAppErrorSchema().safeParse(cause);
  if (!parsed.success) return undefined;
  // An App method's refusal is its words, which the failure record has no
  // field for: keep the message and state no reason, so it is described by it.
  if (parsed.data.code === "METHOD_REFUSED") {
    const words = refusalWordsSchema.safeParse(cause.message);
    if (words.success)
      return new AppError(words.data, {
        code: "METHOD_REFUSED",
        retryable: parsed.data.retryable,
      });
  }
  // The failure record carries no sizes; keep them beside the words.
  if (parsed.data.reason === "request_too_large" && parsed.data.size)
    return requestTooLarge(parsed.data.code, parsed.data.size);
  const value = new AppError("Owned App failure", parsed.data);
  return toAppError(appErrorData(value));
}
