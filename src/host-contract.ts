/** Shared host/browser wire decoding and capability lifetime primitives. */
export { observeHandleCalls } from "./internal/rpc-contract.js";
export {
  APP_ACTIVATION_TYPE,
  APP_CONNECT_TYPE,
  APP_PROTOCOL_VERSION,
  APP_READY_TYPE,
  APP_READY_V2_TYPE,
  APP_READY_V3_TYPE,
  APP_READY_V4_TYPE,
} from "./internal/protocol.js";
export type {
  AppProtocolVersion,
  RegisteredCommandWire,
  NavigationStateWire,
  AppHostReconfigurationWire,
  ConnectRequestWire,
  AppClientRpc,
  AppHostRpc,
  ApprovalCreditReceiverRpc,
  AppConnectMessage,
  AppReadyMessage,
  HostBootstrapWire,
  CapabilityGrantWire,
  ReservedChord,
  VersionedFact,
  CommandHandlerRpc,
  CommandInvocationWire,
  CommandInvocationResultWire,
} from "./internal/protocol.js";
export {
  appInvocation,
  parseConnect,
  parseAppActivation,
  parseBrowserAction,
  parseBrowserActionOutcomeResult,
  parseBootstrapResult,
  parseHostReconfiguration,
  parseContext,
  parseAppSetup,
  parseFact,
  parseAgentActivity,
  parseApprovalPreview,
  parseAgentSessionSelection,
  parseIdentity,
  parseLifecycle,
  parseNavigation,
  parseNavigationActivation,
  parseNavigationState,
  parseNavigationRelay,
  parseNavigationStateInput,
  parsePermissionOutcomeResult,
  parsePermissionRequest,
  parseSetupNeed,
  parseSetupOutcomeResult,
  parseCreditNoticeFactsResult,
  parseReservedChords,
  parseTheme,
  parseVoidResult,
  parseFocus,
  parseCommand,
  parseCommandId,
  parseCommandInvocation,
  parseCommandResult,
  parseRegisteredCommandResult,
  parseCapabilityGrant,
} from "./internal/schemas.js";
export { parseStatusAction, parseStatusItems } from "./internal/status.js";
export {
  legacyToastFor,
  parseLegacyToast,
  parseNotice,
  parseNoticeActivation,
  parseNoticeKey,
} from "./internal/notice.js";
export type { LegacyToast } from "./internal/notice.js";
export {
  callRpc,
  rpcFailure,
  rpcSuccess,
  unwrapRpcResult,
} from "./internal/result.js";
export type { RpcResult } from "./internal/result.js";
export { disposeRpcValue } from "./internal/rpc-disposal.js";
export { createReadonlyStore } from "./internal/store.js";
export { reportCatchFailure } from "./failure.js";
