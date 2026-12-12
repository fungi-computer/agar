import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { appFailureReasons } from "../backend-refusal.js";
import { appDeliveryRefusedSchema } from "./delivery-pending.js";
import { AppError, appErrorCodes } from "../errors.js";

/**
 * What Cap'n Web leaves of an `AppError` a host method threw: a plain `Error`
 * (its class and name do not cross) that keeps the error's own fields.
 */
const receivedAppErrorSchema = Schema.Struct({
  message: Schema.String,
  code: Schema.Literals(appErrorCodes),
  retryable: Schema.Boolean,
  need: Schema.optional(Schema.String),
  reason: Schema.optional(
    Schema.Union([
      Schema.Literals(appFailureReasons),
      appDeliveryRefusedSchema.fields.reason,
    ]),
  ),
  ref: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
});

/**
 * Restore the `AppError` a host method threw from what crossed the RPC
 * boundary, so its stated cause (`detail`, `reason`, `ref`) reaches the
 * window's copy instead of reading as an error the host did not describe.
 * Anything else is rethrown as it came.
 */
function restoredAppError(cause: unknown): AppError | undefined {
  if (cause instanceof AppError) return cause;
  const received = Schema.decodeUnknownOption(receivedAppErrorSchema)(cause);
  if (Option.isNone(received)) return undefined;
  const { message, code, retryable, need, reason, ref, detail } =
    received.value;
  return new AppError(message, {
    code,
    retryable,
    ...(need !== undefined && { need }),
    ...(reason !== undefined && { reason }),
    ...(ref !== undefined && { ref }),
    ...(detail !== undefined && { detail }),
  });
}

/** Run a host call and rethrow the `AppError` it threw, restored. */
export async function restoringAppError<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw restoredAppError(cause) ?? cause;
  }
}
