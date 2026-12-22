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
  unfundedAppDeliveryRefusedMessage,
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
