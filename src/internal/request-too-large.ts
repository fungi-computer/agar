import { appBodySizeMessage, type AppBodySize } from "./app-body-limit.js";
import { AppError, type AppErrorCode } from "./failure-core.js";

/** A body over the limit: a permanent refusal that states its sizes. */
export function requestTooLarge(
  code: AppErrorCode,
  size: AppBodySize,
): AppError {
  return new AppError(appBodySizeMessage("This request", size), {
    code,
    reason: "request_too_large",
    retryable: false,
    size,
  });
}
