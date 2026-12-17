import {
  AppError,
  AppGitStorageFullError,
  type AppErrorCode,
  type AppGitStorageUsage,
} from "../errors.js";
import { parseErrorData } from "./schemas.js";

/** The bounded, serializable App failure fields carried over RPC. */
export type AppErrorData = {
  readonly code: AppErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  /** Only `SETUP_REQUIRED` carries one: what the person must set up. */
  readonly need?: string;
  readonly reason?: AppError["reason"];
  readonly gitStorage?: AppGitStorageUsage;
};

export function appErrorData(cause: unknown): AppErrorData {
  if (cause instanceof AppError) {
    return {
      code: cause.code,
      message: bounded(cause.message),
      retryable: cause.retryable,
      ...(cause.need !== undefined && { need: cause.need }),
      ...(cause.reason !== undefined && { reason: cause.reason }),
      ...(cause.gitStorage !== undefined && { gitStorage: cause.gitStorage }),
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
    if (
      parsed.reason === "free_storage_full" &&
      parsed.gitStorage !== undefined
    )
      return new AppGitStorageFullError(parsed.gitStorage);
    return new AppError(parsed.message, {
      code: parsed.code,
      retryable: parsed.retryable,
      ...(parsed.need !== undefined && { need: parsed.need }),
      ...(parsed.reason !== undefined && { reason: parsed.reason }),
      ...(parsed.gitStorage !== undefined && { gitStorage: parsed.gitStorage }),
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
