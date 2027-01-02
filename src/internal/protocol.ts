import type { CreditNoticeFacts } from "../failure.js";
import type { AppCommand } from "../commands.js";
import type {
  WhistleExecutionOrigin,
  WhistleJsonValue,
} from "@fungi.computer/whistle";
import type {
  AppContext,
  AppIdentity,
  AppLifecycle,
  FocusState,
  SetupNeed,
  SetupOutcome,
} from "../lifecycle.js";
import type {
  AppFileSave,
  AppFileDownload,
  AppBrowserActionOutcome,
  AgentActivity,
  ApprovalPreview,
  AgentSessionSelection,
  AppPermissionOutcome,
  AppPermissionRequest,
  AppStatusAction,
  AppStatusItem,
  FileNavigationInput,
} from "../ui.js";
import type { NoticeActivation, NoticeInput } from "../notices.js";
import type { LegacyToast } from "./notice.js";
import type {
  APP_NAVIGATION_CONTRACT_VERSION,
  AppNavigationActivation,
  AppNavigationState,
  AppUnsavedText,
} from "../window.js";
import type { AppFailureWire } from "../failure.js";
import type { RpcResult } from "./result.js";
import type { WhistleFailure } from "@fungi.computer/whistle";

/**
 * Current App protocol. Version 3 adds computerName to the strict context wire;
 * version 4 adds the Team's setup completion and a queued first Computer
 * (`setup.completion`, `setup.computer`); version 5 replaces the bare toast
 * with notices (`notify`, `clearNotice`, `activateNotice`).
 */
export const APP_PROTOCOL_VERSION = 5 as const;
/**
 * Published Apps and self-hosted Oysters can independently remain on protocol 2,
 * 3 or 4; each is sent only the context fields its strict grammar knows, and a
 * peer below 5 speaks the bare toast in place of notices.
 */
export const APP_PROTOCOL_VERSIONS = [2, 3, 4, APP_PROTOCOL_VERSION] as const;
/** A protocol version supported by both the App and host adapters. */
export type AppProtocolVersion = (typeof APP_PROTOCOL_VERSIONS)[number];
/** Older hosts ignore this tag rather than reject a v5 value in their strict messages. */
export const APP_READY_TYPE = "fungi.app.ready.v5" as const;
/**
 * Sent from the App's window just before a file save, with the browser's own
 * `includeUserActivation` evidence. `request` is the save it belongs to.
 */
export const APP_ACTIVATION_TYPE = "fungi.app.activation" as const;
/** The exact readiness tag understood by published protocol-4 hosts. */
export const APP_READY_V4_TYPE = "fungi.app.ready.v4" as const;
/** The exact readiness tag understood by published protocol-3 hosts. */
export const APP_READY_V3_TYPE = "fungi.app.ready.v3" as const;
/** The exact readiness tag understood by published protocol-2 hosts. */
export const APP_READY_V2_TYPE = "fungi.app.ready" as const;
/** Message type the host posts to hand the App its RPC MessagePort. */
export const APP_CONNECT_TYPE = "fungi.app.connect" as const;

/** Host-to-App calls bound to the admitted iframe epoch. */
export type AppClientRpc = {
  /** Recover only local personal edits before the host disposes this frame. */
  recoverUnsavedText(): Promise<RpcResult<readonly AppUnsavedText[]>>;
  /** End the admitted connection, carrying an optional typed terminal cause. */
  disconnect(error?: AppFailureWire): Promise<RpcResult<void>>;
  /**
   * Ask the App whether its current view can close. With a mode, guarded proves
   * local safety, false keeps the window (it refuses or has unsaved work), and
   * true, never given to automatic, means it cannot be told. Only guarded
   * permits a replacement nobody agreed to.
   */
  requestClose(
    mode?: "automatic" | "silent" | "update",
  ): Promise<RpcResult<boolean | "guarded">>;
  /** Ask the App to go back one step in its own history; `true` when it did. */
  requestBack(): Promise<RpcResult<boolean>>;
  /** Ask the App to go forward one step in its own history; `true` when it did. */
  requestForward(): Promise<RpcResult<boolean>>;
  /** The person used a crumb or header command; `true` when the App acted. */
  activateNavigation(
    activation: AppNavigationActivation,
  ): Promise<RpcResult<boolean>>;
  /** The person used one of the App's status items; `true` when it acted. */
  activateStatus(action: AppStatusAction): Promise<RpcResult<boolean>>;
  /** The person used a notice action the App declared; `true` when it acted. */
  activateNotice(action: NoticeActivation): Promise<RpcResult<boolean>>;
  /** Publish a newer host context to the admitted App. */
  updateContext(context: VersionedFact<AppContext>): Promise<RpcResult<void>>;
  /** Replace the connection’s grants and context without replacing its App root. */
  reconfigure(value: AppHostReconfigurationWire): Promise<RpcResult<void>>;
  /** Publish a newer lifecycle fact to the App. */
  updateLifecycle(
    lifecycle: VersionedFact<AppLifecycle>,
  ): Promise<RpcResult<void>>;
  /** Publish a newer set of shortcuts owned by the host. */
  updateReservedChords(
    chords: VersionedFact<readonly ReservedChord[]>,
  ): Promise<RpcResult<void>>;
  /** Publish a newer host theme. */
  updateTheme(theme: VersionedFact<string>): Promise<RpcResult<void>>;
};

/** The host's handshake message that hands the App its RPC MessagePort. */
export type AppConnectMessage = {
  readonly epoch: string;
  readonly protocolVersion: AppProtocolVersion;
  readonly type: typeof APP_CONNECT_TYPE;
};

/** A report-scoped receiver, released when the card changes or disconnects. */
export type ApprovalCreditReceiverRpc = {
  /** Replace the sentence; null clears it while the balance is unknown. */
  update(text: string | null): Promise<void>;
};

/** App-to-host requests over the authenticated MessagePort. */
export type AppHostRpc = {
  /** Ask the host to open its Computer selector. */
  requestComputerChoice(): Promise<RpcResult<void>>;
  /**
   * Ask the host to save a bounded file. `request` names the one activation
   * message that goes with it; Apps built before it existed send none.
   */
  requestBrowserAction(
    input: AppFileSave | AppFileDownload,
    request?: number,
  ): Promise<RpcResult<AppBrowserActionOutcome>>;
  /** Complete the admitted epoch’s handshake and receive its initial live facts. */
  connect(
    request: ConnectRequestWire,
    /** Separate from the strict request: earlier hosts ignore extra RPC arguments. */
    automaticClose?: true,
    silentClose?: true,
    /** Combines guards, all draft readers and SDK-observed local work. */
    closeSafety?: true,
  ): Promise<RpcResult<HostBootstrapWire>>;
  /** Forward a focused host-owned shortcut and its repeat state. */
  invokeReservedChord(id: string, repeat: boolean): Promise<RpcResult<void>>;
  /** Ask the host to open a file navigation target. */
  openNavigation(input: FileNavigationInput): Promise<RpcResult<void>>;
  /** Ask the host to open the Team’s billing page. */
  openTeamBilling(): Promise<RpcResult<void>>;
  /** Read this person's bounded credit-notice facts; never a Billing authorization. */
  creditNoticeFacts(): Promise<RpcResult<CreditNoticeFacts>>;
  /** Ask the host to open desktop settings. */
  openDesktopSettings(): Promise<RpcResult<void>>;
  /** Ask the host to open setup for a missing feature. */
  openSetup(need: SetupNeed): Promise<RpcResult<SetupOutcome>>;
  /** Ask the host to present additional declared App permissions. */
  requestAppPermissions(
    input: AppPermissionRequest,
  ): Promise<RpcResult<AppPermissionOutcome>>;
  /** Register command metadata and retain its App-owned invocation callback. */
  registerCommand(
    command: AppCommand,
    handler: CommandHandlerRpc,
  ): Promise<RpcResult<RegisteredCommandWire>>;
  /** Report the focused App surface and its editing state. */
  reportFocus(focus: FocusState): Promise<RpcResult<void>>;
  /** Publish the App’s current navigation contract to host chrome. */
  reportNavigation(state: NavigationStateWire): Promise<RpcResult<void>>;
  /** Publish the App’s current status items to host chrome. */
  reportStatus(items: readonly AppStatusItem[]): Promise<RpcResult<void>>;
  /** Say what the open conversation is doing, or clear it. Newer hosts only. */
  reportAgentActivity(activity: AgentActivity | null): Promise<RpcResult<void>>;
  /** The priced card on screen, or null when it closes; never spending authority. */
  reportApprovalPreview(
    preview: Pick<ApprovalPreview, "recordId" | "revision"> | null,
    receiver: ApprovalCreditReceiverRpc,
  ): Promise<RpcResult<void>>;
  /** Report the selected Agent and Session, or clear the selection. */
  reportAgentSessionSelection(
    selection: AgentSessionSelection | null,
  ): Promise<RpcResult<void>>;
  /** Ask the host to tell the person one decoded notice. */
  notify(input: NoticeInput): Promise<RpcResult<void>>;
  /** Resolve the notice under this key. */
  clearNotice(key: string): Promise<RpcResult<void>>;
  /** Protocol 2 to 4 only: the bare toast those Apps send; the host reads it as a notice. */
  showToast(input: LegacyToast): Promise<RpcResult<void>>;
  /** Withdraw an accepted command registration. */
  unregisterCommand(commandId: string): Promise<RpcResult<void>>;
};

/** The versioned navigation contract an App reports to its host. */
export type NavigationStateWire = Readonly<{
  contractVersion: typeof APP_NAVIGATION_CONTRACT_VERSION;
}> &
  AppNavigationState;

/** The App iframe's handshake message announcing it is ready to connect. */
export type AppReadyMessage =
  | {
      readonly protocolVersion: typeof APP_PROTOCOL_VERSION;
      readonly type: typeof APP_READY_TYPE;
    }
  | {
      readonly protocolVersion: 4;
      readonly type: typeof APP_READY_V4_TYPE;
    }
  | {
      readonly protocolVersion: 3;
      readonly type: typeof APP_READY_V3_TYPE;
    }
  | {
      readonly protocolVersion: 2;
      readonly type: typeof APP_READY_V2_TYPE;
    };

/** The handle is deliberately opaque: capability owners define its methods. */
export type CapabilityGrantWire = {
  readonly handle: object;
  readonly id: string;
  readonly version: number;
};

/** An App-owned command callback with explicit invocation cancellation. */
export type CommandHandlerRpc = {
  /** Cancel the correlated in-flight command invocation. */
  cancel(requestId: string): Promise<RpcResult<void>>;
  /** Run one correlated command against the App-owned handler. */
  invoke(
    invocation: CommandInvocationWire,
  ): Promise<RpcResult<CommandInvocationResultWire>>;
};

/** Data-only command outcome crossing the App boundary. */
export type CommandInvocationResultWire =
  | Readonly<{
      readonly status: "handled";
      readonly result?: WhistleJsonValue;
    }>
  | Readonly<{
      readonly status: "failed";
      readonly error: WhistleFailure;
    }>;

/** A correlated command invocation carrying semantic input and execution origin. */
export type CommandInvocationWire = {
  readonly arguments?: WhistleJsonValue;
  readonly commandId: string;
  readonly origin: WhistleExecutionOrigin;
  readonly requestId: string;
};

/** The iframe epoch and negotiated protocol version presented during bootstrap. */
export type ConnectRequestWire = {
  readonly epoch: string;
  readonly protocolVersion: AppProtocolVersion;
};

/** The host identity, live capability handles and versioned facts admitted at connection. */
export type HostBootstrapWire = {
  readonly capabilities: readonly CapabilityGrantWire[];
  readonly context: VersionedFact<AppContext>;
  readonly identity: AppIdentity;
  readonly lifecycle: VersionedFact<AppLifecycle>;
  readonly reservedChords: VersionedFact<readonly ReservedChord[]>;
  readonly theme: VersionedFact<string>;
};

/** Replacement grants and context for an existing admitted App connection. */
export type AppHostReconfigurationWire = {
  readonly capabilities: readonly CapabilityGrantWire[];
  readonly context: VersionedFact<AppContext>;
};

/** The host-issued identity of an accepted command registration. */
export type RegisteredCommandWire = {
  readonly commandId: string;
};

/** A host-owned shortcut chord forwarded by the focused App. */
export type ReservedChord = {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly id: string;
  readonly key: string;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
};

/** A host fact whose version fences stale delivery. */
export type VersionedFact<T> = {
  readonly value: T;
  readonly version: number;
};
