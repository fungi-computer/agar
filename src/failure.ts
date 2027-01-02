/**
 * The shared failure wire: reasons, the one Zod grammar, its codec and the
 * page projection. The thrown AppError family lives in `./errors`; Effect is
 * available only through `./failure-effect`.
 */
export {
  appFailureWhereSchema,
  type AppFailureWhere,
  appApprovalRequiredSchema,
  type AppApprovalRequired,
  appGitStorageUsageSchema,
  type AppGitStorageUsage,
  appDeliveryRefusedMessage,
  creditHeldMessage,
  creditHeldTurnMessage,
  creditRefusalTitle,
  describeCreditRefusal,
  creditNoticeFactsSchema,
  type CreditNoticeFacts,
  type CreditRefusalSubject,
  type CreditRefusalDescription,
  creditArrivingMessage,
  creditRefillingMessage,
  creditTakenBackMessages,
  isCreditCause,
  starterCreditEndedMessage,
  unfundedAppDeliveryRefusedMessage,
  databaseUnavailableMessage,
  doorErrorCodes,
  appFailureReasons,
  appFailureReasonSchema,
  platformFailureCodeSchema,
  type AppFailureReason,
  referenceSchema as failureReferenceSchema,
  hostOwnedReasons,
  isHostOwnedReason,
  describesAppError,
  reportCatchFailure,
  appFailureWireSchema,
  type AppFailureWire,
  doorFailureSchema,
  type DoorFailure,
  type FailureReporter,
  appFailureCode,
  appBackendRefusalSchema,
  reportFailureAt,
  appErrorData,
  fromData as appFailureFromData,
  toAppError as appFailureToError,
  type UiFailure,
  decodeFailure,
} from "./internal/failure-core.js";
export { AppFailureCodec } from "./internal/failure-codec.js";

import type { AppFailureWire } from "./internal/failure-core.js";

/** Safe Home-file copy shared by native hosts; never pass backend prose here. */
export function homeInstructionsFailure(
  operation: "read" | "save",
  cause:
    | "not_ready"
    | "starting_timeout"
    | "timed_out"
    | "unavailable"
    | "capacity"
    | "read_only"
    | "storage_full"
    | "unsynced"
    | "denied"
    | "suspended",
): AppFailureWire {
  if (cause === "denied")
    return { reason: "actor_not_allowed", retryable: false };
  if (cause === "suspended") return { reason: "suspended", retryable: false };
  if (cause === "storage_full")
    return { reason: "computer_storage_full", retryable: false };
  if (cause === "unsynced")
    return { reason: "computer_machine_unreachable", retryable: true };
  const detail = {
    not_ready:
      "Your Agent's Computer is not ready. If it is waking, try again shortly; otherwise start or reconnect it in Computers.",
    starting_timeout:
      operation === "read"
        ? "Your Agent's Computer is still waking. Try loading AGENTS.md again shortly."
        : "Your Agent's Computer is still waking. Reload AGENTS.md before trying to save again.",
    timed_out:
      operation === "read"
        ? "Reading AGENTS.md from your Agent's Computer timed out. Try loading it again shortly."
        : "Saving AGENTS.md to your Agent's Computer timed out. It may have saved; reload the file before trying again.",
    unavailable:
      operation === "read"
        ? "Your Agent's Computer is unavailable right now. Check it in Computers, then try loading AGENTS.md again."
        : "Your Agent's Computer is unavailable, so saving AGENTS.md could not be confirmed. Reload the file before trying again.",
    capacity:
      "Your Agent's Computer cannot start because capacity is full. Try again shortly.",
    read_only:
      "AGENTS.md is read-only on your Agent's Computer. Choose a writable Home or change the file's permissions.",
  }[cause];
  return {
    reason: "computer_refused",
    retryable:
      cause !== "read_only" &&
      !(
        operation === "save" &&
        (cause === "timed_out" || cause === "unavailable")
      ),
    detail,
  };
}
