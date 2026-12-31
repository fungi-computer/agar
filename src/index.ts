export {
  FungiAuthorSchema,
  RequestAuthorSchema,
  FungiDelegationReplySchema,
  FungiMessageMetaSchema,
  messageAuthor,
  messageDisplayAuthor,
  messageDelegationReply,
  authorMeta,
  authorKey,
  authorMemberId,
  isChannelParty,
} from "./agent-message-meta.js";
export type {
  FungiAuthor,
  FungiDelegationReply,
  FungiMessageMeta,
  MessageMetaValue,
  AuthorMeta,
  RequestAuthor,
} from "./agent-message-meta.js";
export { createAppHistory } from "./history.js";
export type { AppHistory, AppHistorySnapshot } from "./history.js";
export { createCapabilityRegistry, defineCapability } from "./capabilities.js";
export { pending, pendingSchema } from "./pending.js";
export type { Pending } from "./pending.js";
export type {
  CapabilityContract,
  CapabilityDirectory,
  CapabilityRegistry,
} from "./capabilities.js";
export {
  agentAvatar,
  agentInstructions,
  readAppAgentInstructions,
  setAppAgentInstructions,
  appAgentInstructionsReadInputSchema,
  appAgentInstructionsSchema,
  appAgentInstructionsSetInputSchema,
  agentList,
  agentManage,
  agentRename,
  agentSessionRead,
  agentSessionWrite,
  agentToolPolicy,
  agentExtensions,
  agentStop,
  agentStopAllResultSchema,
  agentStopAllSummary,
  appAgentStopInputSchema,
  stopAppAgentTree,
  createAppAgent,
  archiveAppAgent,
  restoreAppAgent,
  listArchivedAppAgents,
  appAgentArchiveInputSchema,
  appAgentArchiveResultSchema,
  renameAppAgent,
  setAppAgentAvatar,
  appAgentAvatarInputSchema,
  appAgentAvatarSchema,
  appAgentCreateInputSchema,
  appAgentRenameInputSchema,
  appAgentSchema,
  appAgentToolPolicyResultSchema,
  appAgentToolPolicyStatusSchema,
  appAgentExtensionSchema,
  appAgentExtensionsResultSchema,
  appAgentExtensionsSchema,
  listAppAgents,
  openAppAgent,
} from "./agents.js";
export type {
  AppAgent,
  AppAgentArchiveInput,
  AppAgentArchiveResult,
  AppAgentInstructions,
  AppAgentInstructionsHandle,
  AppAgentInstructionsSetInput,
  AppAgentAvatarHandle,
  AppAgentAvatarInput,
  AppAgentCreateHandle,
  AppAgentCreateInput,
  AppAgentDirectoryHandle,
  AppAgentExtension,
  AppAgentExtensions,
  AppAgentExtensionsHandle,
  AppAgentExtensionsResult,
  AppAgentListHandle,
  AppAgentRenameHandle,
  AppAgentRenameInput,
  AppAgentStopHandle,
  AppAgentStopInput,
  AgentStopAllResult,
  AppAgentToolPolicyHandle,
  AppAgentToolPolicyResult,
  AppAgentToolPolicyStatus,
  AppAgentTransport,
  AppAgentTransportHandle,
} from "./agents.js";
export {
  mediaGeneration,
  mediaGenerationFailureSchema,
  mediaGenerationReferenceSchema,
  mediaGenerationSelectionSchema,
  mediaModelSchema,
  mediaShare,
  mediaShareInputSchema,
  mediaShareStatusSchema,
  openMediaGeneration,
} from "./media.js";
export type {
  MediaShareHandle,
  MediaShareInput,
  MediaShareStatus,
  MediaGenerationHandle,
  MediaGenerationAttempt,
  MediaGenerationAttemptHandle,
  MediaGenerationFailure,
  MediaGenerationInput,
  MediaGenerationOutcome,
  MediaGenerationReference,
  MediaGenerationResult,
  MediaGenerationQuote,
  MediaGenerationSelection,
  MediaModel,
  MediaOutputFormat,
  MediaGenerationSession,
} from "./media.js";
export type {
  AppCommand,
  AppCommandHandler,
  AppCommandInvocation,
  AppCommands,
} from "./commands.js";
export { registerCatalog } from "./commands.js";
/** Data exchanged by iframe and host before the RPC MessagePort takes over. */
export {
  APP_CONNECT_TYPE,
  APP_PROTOCOL_VERSION,
  APP_PROTOCOL_VERSIONS,
  APP_READY_TYPE,
  APP_READY_V2_TYPE,
  APP_READY_V3_TYPE,
  APP_READY_V4_TYPE,
} from "./internal/protocol.js";
export type {
  AppProtocolVersion,
  AppConnectMessage,
  AppReadyMessage,
} from "./internal/protocol.js";
export {
  AppError,
  readAppFailure,
  readHostRefusal,
  sessionEndedMessage,
} from "./errors.js";
export {
  appDeliveryPendingSchema,
  appDeliveryRefusedSchema,
  appDeliveryErrorSchema,
} from "./internal/delivery-pending.js";
export {
  appDeliveryRefusedMessage,
  creditArrivingMessage,
  creditRefillingMessage,
  creditTakenBackMessages,
  isCreditCause,
  unfundedAppDeliveryRefusedMessage,
} from "./failure.js";
export type { AppDeliveryPending } from "./errors.js";
export { statusActionAllowed, statusText } from "./status.js";
export {
  APP_BROWSER_SAVE_MAX_BYTES,
  APP_BROWSER_COPY_MAX_BYTES,
  APP_RIGHTS,
  APP_STATUS_ITEMS_MAX,
  APP_STATUS_OPTIONS_MAX,
  APP_STATUS_TEXT_MAX,
} from "./ui.js";
export { parseAgentActivity as parseAppAgentActivity } from "./internal/schemas.js";
export {
  parseStatusAction as parseAppStatusAction,
  parseStatusItems as parseAppStatusItems,
} from "./internal/status.js";
export type { AppErrorCode, AppErrorOptions } from "./errors.js";
export type {
  AppContext,
  AppIdentity,
  AppOpenRequest,
  AppLifecycle,
  AppSetup,
  AppSetupComputer,
  FocusState,
  SetupNeed,
  SetupOutcome,
  SetupState,
} from "./lifecycle.js";
export type { AppRoot } from "./root.js";
export type {
  AgentActivity,
  AgentActivityPhase,
  AgentSessionSelection,
} from "./ui.js";
export type {
  NoticeAction,
  NoticeActivation,
  NoticeInput,
  NoticeTone,
} from "./notices.js";
export type { Disposer, ReadonlyStore } from "./store.js";
export type {
  AppBrowserAction,
  AppFileSave,
  AppFileDownload,
  AppBrowserActionOutcome,
  AppBrowserActionRefusal,
  AgentAccessOperation,
  AppPermissionOutcome,
  AppPermissionRequest,
  AppPermissions,
  AppRight,
  AppRightState,
  AppStatusPriority,
  AppStatusAction,
  AppStatusActionHandler,
  AppStatusIcon,
  AppStatusItem,
  AppStatusOption,
  AppStatusTone,
  ComputerAccessOperation,
  EventAccessOperation,
  FileNavigationInput,
  GenerationAccessOperation,
  GitAccessOperation,
  AppNoticeActionHandler,
  HostUi,
  ApprovalPreview,
  WorkflowAccessOperation,
} from "./ui.js";
export { resultRowSchemaV1, type ResultRow } from "@fungi.computer/gills";
export {
  APP_NAVIGATION_CONTRACT_VERSION,
  APP_NAVIGATION_CRUMBS_MAX,
  APP_NAVIGATION_LABEL_MAX,
  APP_NAVIGATION_MENU_MAX,
  APP_NAVIGATION_PRIMARY_MAX,
  APP_NAVIGATION_SIBLINGS_MAX,
  APP_NAVIGATION_STATUS_MAX,
  APP_NAVIGATION_TITLE_MAX,
  APP_NAVIGATION_VIEWS_MAX,
  inertHostNavigation,
  navigationActivationAllowed,
} from "./window.js";
export type {
  AppBackHandler,
  AppForwardHandler,
  AppCrumb,
  AppHeaderCommand,
  AppHeaderStatus,
  AppView,
  AppNavigationActivation,
  AppNavigationActivationHandler,
  AppNavigationState,
  AppWindow,
  BeforeAppClose,
  AppDraft,
  AppUnsavedText,
  UnsavedTextReader,
  HostNavigation,
} from "./window.js";

export { appStorage, AppStorageError } from "./storage.js";
export type {
  AppStorage,
  AppStorageWatch,
  AppStorageWrite,
  AppStorageReset,
  ResolvedAppStorage,
} from "./storage.js";

export { approvals } from "./approvals.js";
