import * as z from "zod";
import {
  AppError,
  appApprovalRequiredSchema,
  appBodySizeSchema,
  appErrorCodes,
  appFailureReasons,
  appFailureWhereSchema,
  appGitStorageUsageSchema,
} from "./failure-core.js";
import { restoreAppError } from "./failure-rpc.js";

/** What arrived in the window, for each AppError made of it here. */
const arrived = new WeakMap<AppError, Error>();

/**
 * Run a host call and rethrow the `AppError` it threw, restored: with a reason
 * and that reason's own words, also where the host stated only a code.
 */
export async function restoringAppError<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    const original =
      cause instanceof AppError ? (arrived.get(cause) ?? cause) : cause;
    throw restoreAppError(original) ?? cause;
  }
}

// Built on first use: idle host isolates keep no failure schemas alive.
const crossedAppErrorSchema = /* @__PURE__ */ z.lazy(() => {
  const text = z.string().optional().catch(undefined);
  return z.object({
    code: z.enum(appErrorCodes),
    retryable: z.boolean(),
    // One field that a newer host words differently costs only that field.
    reason: z
      .enum([...appFailureReasons, "capacity", "unfunded_capacity_full"])
      .optional()
      .catch(undefined),
    need: text,
    ref: text,
    detail: text,
    where: appFailureWhereSchema.optional().catch(undefined),
    approval: appApprovalRequiredSchema.optional().catch(undefined),
    gitStorage: appGitStorageUsageSchema.optional().catch(undefined),
    size: appBodySizeSchema.optional().catch(undefined),
  });
});

/**
 * The AppError that a host threw, after its connection into the App's window:
 * that keeps an error's words and fields, but not its class or name. Nothing is
 * worded anew, so an App can show what its host said and branch on the code.
 * Null for anything else, such as a refusal with codes of its own.
 *
 * Only for a handle that the host itself gave. Whoever is at the far end can
 * write these fields, so an App's own error must never come through here.
 */
export function thrownByHost(cause: unknown): AppError | null {
  if (cause instanceof AppError || !(cause instanceof Error)) return null;
  const stated = crossedAppErrorSchema.safeParse(cause);
  if (!stated.success) return null;
  const thrown = new AppError(cause.message, { ...stated.data, cause });
  arrived.set(thrown, cause);
  return thrown;
}
