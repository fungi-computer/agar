import { restoreAppError } from "./failure-rpc.js";

/** Run a host call and rethrow the `AppError` it threw, restored. */
export async function restoringAppError<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw restoreAppError(cause) ?? cause;
  }
}
