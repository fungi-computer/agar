import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { appFailureReasons } from "../backend-refusal.js";
import { AppError, appErrorCodes, type AppErrorCode } from "../errors.js";
import { parseErrorData } from "./schemas.js";

/** The bounded, serializable App failure fields carried over RPC. */
export type AppErrorData = {
  readonly code: AppErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  /** Only `SETUP_REQUIRED` carries one: what the person must set up. */
  readonly need?: string;
};

export function appErrorData(cause: unknown): AppErrorData {
  if (cause instanceof AppError) {
    return {
      code: cause.code,
      message: bounded(cause.message),
      retryable: cause.retryable,
      ...(cause.need !== undefined && { need: cause.need }),
    };
  }
  return {
    code: "HOST_FAILURE",
    message: "Host operation failed",
    retryable: false,
  };
}

/** Decode remote App error data and restore the local typed AppError. */
export function appErrorFromData(value: AppErrorData): AppError {
  try {
    const parsed = parseErrorData(value);
    return new AppError(parsed.message, {
      code: parsed.code,
      retryable: parsed.retryable,
      ...(parsed.need !== undefined && { need: parsed.need }),
    });
  } catch (cause) {
    return new AppError("The host returned a malformed error", {
      cause,
      code: "PROTOCOL",
      retryable: false,
    });
  }
}

function bounded(message: string): string {
  const clean = message.trim().slice(0, 512);
  return clean || "Host operation failed";
}

/**
 * What Cap'n Web leaves of an `AppError` a host method threw: a plain `Error`
 * (its class and name do not cross) that keeps the error's own fields.
 */
const receivedAppErrorSchema = Schema.Struct({
  message: Schema.String,
  code: Schema.Literals(appErrorCodes),
  retryable: Schema.Boolean,
  need: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.Literals(appFailureReasons)),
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
