import { creditNoticeFactsSchema, type CreditNoticeFacts } from "./failure.js";
import {
  appCapabilityIds,
  requiresHumanApproval,
} from "@fungi.computer/puffball";
import {
  type LegacyToast,
  parseLegacyToast,
  parseNotice,
  parseNoticeActivation,
  parseNoticeKey,
} from "./internal/notice.js";
import type { NoticeActivation, NoticeInput } from "./notices.js";
import { parseStatusAction, parseStatusItems } from "./internal/status.js";
import type { AppRegionConnection } from "./backend.js";
import { maxAppRegionMessageBytes } from "@fungi.computer/puffball/app-method-runtime";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
/**
 * WHY: the host adapter is the sole authority for iframe identity, epochs,
 * and Cap'n Web resource lifetime; apps never authorize themselves (2026-08-27).
 */
import {
  newMessagePortRpcSession,
  RpcStub,
  type RpcStub as RpcStubType,
  RpcTarget,
} from "@fungi.computer/capnweb";

import type { AppCommand } from "./commands.js";
import type {
  WhistleExecutionOrigin,
  WhistleJsonValue,
} from "@fungi.computer/whistle";
import {
  WhistleActionError,
  WhistleAgentAuthority,
} from "@fungi.computer/whistle";
import type {
  AppContext,
  AppIdentity,
  FocusState,
  SetupNeed,
  SetupOutcome,
} from "./lifecycle.js";
import type {
  AppNavigationActivation,
  AppNavigationState,
  AppUnsavedText,
} from "./window.js";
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
} from "./ui.js";

import { AppError } from "./errors.js";
import { reportCatchFailure } from "./failure.js";
import { disposeRpcValue } from "./internal/rpc-disposal.js";
import { disconnectHost } from "./internal/disconnect-host.js";
import {
  APP_CONNECT_TYPE,
  APP_PROTOCOL_VERSION,
  APP_READY_TYPE,
  APP_READY_V2_TYPE,
  APP_READY_V3_TYPE,
  APP_READY_V4_TYPE,
  type AppProtocolVersion,
  type AppConnectMessage,
  type AppClientRpc,
  type AppHostRpc,
  type AppHostReconfigurationWire,
  type CommandHandlerRpc,
  type ApprovalCreditReceiverRpc,
  type CommandInvocationWire,
  type ConnectRequestWire,
  type HostBootstrapWire,
  type NavigationStateWire,
  type RegisteredCommandWire,
  type VersionedFact,
} from "./internal/protocol.js";
import {
  callRpc,
  rpcFailure,
  rpcSuccess,
  type RpcResult,
} from "./internal/result.js";
import {
  parseFileSave,
  parseChordInvocation,
  parseCommandResultRpc,
  parseBackDecisionResult,
  parseCloseDecisionResult,
  parseUnsavedTextResult,
  parseCommand,
  parseCommandId,
  parseConnectRequest,
  parseContextFact,
  parseFocus,
  parseAgentActivity,
  parseApprovalPreview,
  parseAgentSessionSelection,
  parseLocalHostBootstrap,
  parseHostLifecycleFact,
  parseNavigation,
  parseNavigationActivation,
  parseNavigationState,
  parsePermissionRequest,
  parseSetupNeed,
  parseReady,
  parseReservedChordsFact,
  parseThemeFact,
  parseVoidResult,
} from "./internal/schemas.js";
import {
  createTerminalGate,
  type TerminalGate,
} from "./internal/terminal-gate.js";

export type AppHost = {
  /** Read personal edits over this local frame connection, without server access. */
  recoverUnsavedText(): Promise<readonly AppUnsavedText[]>;
  disconnect(error?: AppError): Promise<void>;
  dispose(): void;
  /** This epoch supports silent, idle-only automatic replacement checks. */
  readonly automaticClose?: boolean;
  /** This epoch can silently recheck a person's close without vetoing server work. */
  readonly silentClose?: boolean;
  /** Ordinary questions may save or ask. `automatic` also requires idle work.
   * `silent` only rechecks local close guards, after an ordinary question and
   * under the caller's input barrier; it never asks or vetoes server activity. */
  requestClose(mode?: "automatic" | "silent"): Promise<boolean>;
  /**
   * A page Update: false means the App keeps its window, undefined that it
   * cannot establish local safety. `silent` rechecks without asking the person,
   * and is only for an App that supports it.
   */
  requestUpdate(mode?: "silent"): Promise<boolean | undefined>;
  /** Ask the App to go back one step in its own history; `true` when it did. */
  requestBack(): Promise<boolean>;
  /** Ask the App to go forward one step in its own history; `true` when it did. */
  requestForward(): Promise<boolean>;
  /** Deliver the person's use of a crumb or header command; `true` when the App acted. */
  activateNavigation(activation: AppNavigationActivation): Promise<boolean>;
  /** Deliver the person's use of a status item; `true` when the App acted. */
  activateStatus(action: AppStatusAction): Promise<boolean>;
  /** Deliver the person's use of a notice action; `true` when the App acted. */
  activateNotice(action: NoticeActivation): Promise<boolean>;
  updateContext(fact: AppHostFact<AppContext>): Promise<void>;
  reconfigure(value: AppHostReconfiguration): Promise<void>;
  updateLifecycle(fact: AppHostFact<"connected" | "suspended">): Promise<void>;
  updateReservedChords(
    fact: AppHostFact<readonly AppHostReservedChord[]>,
  ): Promise<void>;
  updateTheme(fact: AppHostFact<string>): Promise<void>;
};

export type AppHostReconfiguration = {
  readonly capabilities: AppHostLaunch["capabilities"];
  readonly context: AppHostFact<AppContext>;
};

export type AppHostFact<T> = {
  readonly value: T;
  readonly version: number;
};

export type AppHostHandlers = {
  /** Open the embedding host's picker, without accepting an App-selected Computer. */
  readonly requestComputerChoice?: () => Promise<void>;
  readonly requestBrowserAction?: (
    input: AppFileSave | AppFileDownload,
    request?: number,
  ) => Promise<AppBrowserActionOutcome>;
  readonly invokeReservedChord: (input: {
    readonly id: string;
    readonly repeat: boolean;
  }) => Promise<void>;
  readonly onDisconnect: () => Promise<void>;
  readonly openNavigation: (input: FileNavigationInput) => Promise<void>;
  readonly openTeamBilling?: () => Promise<void>;
  /** Bound to the current Team and person by the host; never supplied by the App. */
  readonly creditNoticeFacts?: () => Promise<CreditNoticeFacts>;
  readonly openDesktopSettings?: () => Promise<void>;
  /** Route the person to the host's setup surface; absent means `unavailable`. */
  readonly openSetup?: (need: SetupNeed) => Promise<SetupOutcome>;
  readonly requestAppPermissions?: (
    input: AppPermissionRequest,
  ) => Promise<AppPermissionOutcome>;
  readonly registerCommands: (input: {
    /** Host-only live authority; never supplied by the guest declaration. */
    readonly agentAuthority?: WhistleAgentAuthority;
    readonly commands: readonly AppCommand[];
    readonly invoke: (
      commandId: string,
      input: {
        readonly arguments?: WhistleJsonValue;
        readonly origin: WhistleExecutionOrigin;
        readonly signal?: AbortSignal;
      },
    ) => Promise<WhistleJsonValue | undefined>;
  }) => Promise<AppCommandContribution>;
  readonly reportFocus: (input: FocusState) => Promise<void>;
  /** The App's latest navigation state; hosts without window chrome omit it. */
  readonly reportNavigation?: (input: AppNavigationState) => Promise<void>;
  /** The App's latest status readouts; hosts without a status bar omit it. */
  readonly reportStatus?: (items: readonly AppStatusItem[]) => Promise<void>;
  /** The App's open conversation phase; hosts that do not show it omit it. */
  readonly reportAgentActivity?: (input: AgentActivity | null) => Promise<void>;
  /** Display-only quote for the current card; absence means no desktop preview. */
  readonly reportApprovalPreview?: (
    input: Pick<ApprovalPreview, "recordId" | "revision"> | null,
    receive: (text: string | null) => Promise<void>,
  ) => Promise<void>;
  readonly reportAgentSessionSelection: (
    input: AgentSessionSelection | null,
  ) => Promise<void>;
  /** Tell the person one decoded desktop-reach notice; the host stamps the App's name. */
  readonly notify: (input: NoticeInput) => Promise<void>;
  /** Resolve the App's notice under this key. */
  readonly clearNotice: (key: string) => Promise<void>;
};

/** One host-owned Whistle contribution for all commands in an App mount. */
export type AppCommandContribution = {
  readonly update: (commands: readonly AppCommand[]) => void;
  readonly dispose: () => void;
};

export type AppHostLaunch = {
  readonly capabilities: readonly {
    /** A live Cap'n Web handle; it remains opaque to the adapter. */
    readonly handle: object;
    readonly id: string;
    readonly version: number;
  }[];
  readonly context: AppHostFact<AppContext>;
  readonly identity: AppIdentity;
  readonly lifecycle: AppHostFact<"connected" | "suspended">;
  readonly reservedChords: AppHostFact<readonly AppHostReservedChord[]>;
  readonly theme: AppHostFact<string>;
};

export type AppHostReservedChord = {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly id: string;
  readonly key: string;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
};

export type ConnectAppHostOptions = {
  readonly appWindow: {
    postMessage(
      message: AppConnectMessage,
      targetOrigin: string,
      transfer: Transferable[],
    ): void;
  };
  /** Serialized document origin; "null" requires a host-owned opaque sandbox. */
  readonly expectedAppOrigin: string;
  readonly handlers: AppHostHandlers;
  readonly hostWindow: Pick<Window, "addEventListener" | "removeEventListener">;
  readonly launch: AppHostLaunch;
  readonly signal?: AbortSignal;
};

/** Only the addressed postMessage door is needed to mount an App. */
type AppWindowPort = {
  postMessage(
    message: AppConnectMessage,
    targetOrigin: string,
    transfer: Transferable[],
  ): void;
};

/** One pending or live mount belongs to each iframe WindowProxy. */
/** Longer than the App's 200ms ready resend, so one full cycle is normally seen
 * (a hidden or busy page can delay the resend past it). */
const READY_OFFER_WINDOW_MS = 250;
const liveMounts = new WeakMap<AppWindowPort, PendingHostMount>();

type RetainedCommand = {
  readonly callback: RetainedCommandHandler;
  readonly requests: Set<string>;
  readonly command: AppCommand;
};

type RetainedCommandHandler = RpcStubType<CommandHandlerRpc>;
const retainedCommandHandlerSchema = Schema.declare<RetainedCommandHandler>(
  (value): value is RetainedCommandHandler => value instanceof RpcStub,
);
const approvalCreditReceiverSchema = Schema.declare<
  RpcStubType<ApprovalCreditReceiverRpc>
>(
  (value): value is RpcStubType<ApprovalCreditReceiverRpc> =>
    value instanceof RpcStub,
);

type PendingRegistration = Readonly<{
  readonly commandId: string;
  readonly command: RetainedCommand;
}>;

const observeAgentAuthority = Symbol("observeAgentAuthority");

class MountedHost extends RpcTarget implements AppHostRpc {
  readonly #agentAuthority = new WhistleAgentAuthority("automatic");
  readonly #commands = new Map<string, RetainedCommand>();
  readonly #pendingCommands = new Map<string, RetainedCommand>();
  readonly #pendingUnregistrations = new Set<string>();
  #contribution: AppCommandContribution | undefined;
  #sync: Promise<void> = Promise.resolve();
  #connected = false;
  #automaticClose = false;
  #silentClose = false;
  #closeSafety = false;
  #disposed = false;
  #creditReceiver: RpcStubType<ApprovalCreditReceiverRpc> | undefined;
  readonly #handlers: AppHostHandlers;
  readonly #launch: HostBootstrapWire;
  #onConnected: (() => void) | undefined;
  #onFatal: (() => void) | undefined;

  constructor(
    launch: AppHostLaunch,
    handlers: AppHostHandlers,
    readonly epoch: string,
    readonly protocolVersion: AppProtocolVersion,
  ) {
    super();
    this.#launch = parseLocalHostBootstrap(launch);
    this.#handlers = handlers;
    this[observeAgentAuthority](launch.capabilities);
  }

  connect(
    value: ConnectRequestWire,
    automaticClose?: true,
    silentClose?: true,
    closeSafety?: true,
  ) {
    try {
      this.#assertLive();
      const request = parseConnectRequest(value);
      if (request.protocolVersion !== this.protocolVersion)
        throw protocolError(
          "The App changed protocol version during connection",
        );
      if (this.#connected || request.epoch !== this.epoch)
        throw identityError();
      this.#automaticClose = Schema.is(Schema.Literal(true))(automaticClose);
      this.#silentClose = Schema.is(Schema.Literal(true))(silentClose);
      this.#closeSafety = Schema.is(Schema.Literal(true))(closeSafety);
      this.#connected = true;
      this.#onConnected?.();
      return Promise.resolve(
        rpcSuccess({
          ...this.#launch,
          context: contextForPeer(this.#launch.context, this.protocolVersion),
        }),
      );
    } catch (cause) {
      return Promise.resolve(rpcFailure<HostBootstrapWire>(cause));
    }
  }

  [observeAgentAuthority](capabilities: AppHostLaunch["capabilities"]): void {
    const human = capabilities.some(({ id }) => {
      const known = appCapabilityIds.find((candidate) => candidate === id);
      // An unknown host handle has no established automatic-execution contract.
      return known === undefined || requiresHumanApproval([known]);
    });
    if (!human) return;
    try {
      this.#agentAuthority.requireHuman();
    } catch (cause) {
      if (
        !(cause instanceof WhistleActionError) ||
        cause.code !== "agent_command_in_progress"
      )
        throw cause;
      throw new AppError(cause.message, {
        cause,
        code: "CAPABILITY_DENIED",
        retryable: true,
      });
    }
  }

  async invokeReservedChord(id: string, repeat: boolean) {
    return this.#call(() =>
      this.#handlers.invokeReservedChord(parseChordInvocation({ id, repeat })),
    );
  }

  isConnected(): boolean {
    return this.#connected;
  }

  supportsAutomaticClose(): boolean {
    return this.#automaticClose && this.#closeSafety;
  }

  supportsSilentClose(): boolean {
    return this.#silentClose && this.#closeSafety;
  }

  supportsCloseSafety(): boolean {
    return this.#closeSafety;
  }

  onConnected(callback: () => void): void {
    this.#onConnected = callback;
  }

  onFatal(callback: () => void): void {
    this.#onFatal = callback;
  }

  async requestComputerChoice() {
    return this.#call(() => {
      if (this.#handlers.requestComputerChoice === undefined)
        throw new AppError("Computer choice is unavailable in this host", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      return this.#handlers.requestComputerChoice();
    });
  }

  async requestBrowserAction(
    value: AppFileSave | AppFileDownload,
    request?: number,
  ) {
    return this.#answer<AppBrowserActionOutcome>(async () => {
      const parsed = parseFileSave(value);
      if (parsed.kind === "refused") return parsed;
      return (
        this.#handlers.requestBrowserAction?.(
          parsed,
          Number.isSafeInteger(request) ? request : undefined,
        ) ?? {
          kind: "refused",
          reason: "unavailable",
        }
      );
    });
  }

  async openNavigation(value: FileNavigationInput) {
    return this.#call(() =>
      this.#handlers.openNavigation(parseNavigation(value)),
    );
  }

  async creditNoticeFacts() {
    return this.#answer(async () => {
      if (this.#handlers.creditNoticeFacts === undefined)
        throw new AppError("Credit notice facts are unavailable in this host", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      return creditNoticeFactsSchema.parse(
        await this.#handlers.creditNoticeFacts(),
      );
    });
  }

  async openTeamBilling() {
    return this.#call(() => {
      if (this.#handlers.openTeamBilling === undefined)
        throw new AppError("Billing is unavailable in this host", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      return this.#handlers.openTeamBilling();
    });
  }

  async openDesktopSettings() {
    return this.#call(() => {
      if (this.#handlers.openDesktopSettings === undefined)
        throw new AppError("Desktop settings are unavailable in this host", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      return this.#handlers.openDesktopSettings();
    });
  }

  async openSetup(value: SetupNeed) {
    return this.#answer<SetupOutcome>(async () => {
      const need = parseSetupNeed(value);
      return (await this.#handlers.openSetup?.(need)) ?? "unavailable";
    });
  }

  async requestAppPermissions(value: AppPermissionRequest) {
    return this.#answer(() => {
      if (this.#handlers.requestAppPermissions === undefined)
        throw new AppError("App permissions are unavailable in this host", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      return this.#handlers.requestAppPermissions(
        parsePermissionRequest(value),
      );
    });
  }

  async registerCommand(value: AppCommand, handler: CommandHandlerRpc) {
    let registration: PendingRegistration | undefined;
    try {
      registration = this.#admitCommand(value, handler);
      await this.#registerPendingCommand(registration);
      return rpcSuccess<RegisteredCommandWire>(
        Object.freeze({ commandId: registration.commandId }),
      );
    } catch (cause) {
      if (registration) this.#discardPending(registration);
      return rpcFailure<RegisteredCommandWire>(cause);
    }
  }

  async reportFocus(value: FocusState) {
    return this.#call(() => this.#handlers.reportFocus(parseFocus(value)));
  }

  async reportStatus(value: readonly AppStatusItem[]) {
    return this.#call(() => {
      const items = parseStatusItems(value);
      return this.#handlers.reportStatus?.(items) ?? Promise.resolve();
    });
  }

  async reportAgentActivity(value: AgentActivity | null) {
    return this.#call(() => {
      const activity = parseAgentActivity(value);
      return (
        this.#handlers.reportAgentActivity?.(activity) ?? Promise.resolve()
      );
    });
  }

  async reportApprovalPreview(
    value: Pick<ApprovalPreview, "recordId" | "revision"> | null,
    receiver: ApprovalCreditReceiverRpc,
  ) {
    return this.#call(async () => {
      const preview = parseApprovalPreview(value);
      const next = Schema.decodeUnknownSync(approvalCreditReceiverSchema)(
        receiver,
      ).dup();
      const previous = this.#creditReceiver;
      this.#creditReceiver = next;
      try {
        await this.#handlers.reportApprovalPreview?.(preview, (text) =>
          this.#disposed || this.#creditReceiver !== next
            ? Promise.resolve()
            : next.update(text),
        );
      } finally {
        disposeRpcValue(previous);
      }
    });
  }

  async reportNavigation(value: NavigationStateWire) {
    return this.#call(() => {
      const state = parseNavigationState(value);
      return this.#handlers.reportNavigation?.(state) ?? Promise.resolve();
    });
  }

  async reportAgentSessionSelection(value: AgentSessionSelection | null) {
    return this.#call(() =>
      this.#handlers.reportAgentSessionSelection(
        parseAgentSessionSelection(value),
      ),
    );
  }

  async notify(value: NoticeInput) {
    return this.#call(() => {
      const notice = parseNotice(value);
      // The host's center hears desktop notices only; the rest are the App's own.
      return notice.reach === "desktop"
        ? this.#handlers.notify(notice)
        : Promise.resolve();
    });
  }

  async clearNotice(key: string) {
    return this.#call(() => this.#handlers.clearNotice(parseNoticeKey(key)));
  }

  /** Protocols 2 to 4 only: their bare toast is read here as a notice. */
  async showToast(value: LegacyToast) {
    return this.#call(() => {
      if (this.protocolVersion >= 5)
        throw protocolError("A protocol 5 App sent a bare toast");
      return this.#handlers.notify(parseLegacyToast(value));
    });
  }

  [Symbol.dispose](): void {
    if (this.#disposed) return;
    this.#disposed = true;
    disposeRpcValue(this.#creditReceiver);
    this.#creditReceiver = undefined;
    for (const command of this.#commands.values()) {
      try {
        this.#release(command);
      } catch (cause) {
        console.warn("App host command cleanup failed", cause);
      }
    }
    this.#commands.clear();
    for (const command of this.#pendingCommands.values()) {
      try {
        this.#release(command);
      } catch (cause) {
        console.warn("App host pending command cleanup failed", cause);
      }
    }
    this.#pendingCommands.clear();
    this.#pendingUnregistrations.clear();
    this.#releaseContribution();
  }

  unregisterCommand(value: string) {
    try {
      this.#assertConnected();
      const commandId = parseCommandId(value);
      const command = this.#commands.get(commandId);
      if (!command)
        throw new AppError("Unknown command", {
          code: "INVALID_ARGUMENT",
          retryable: false,
        });
      if (this.#pendingUnregistrations.has(commandId))
        throw new AppError("Command is already unregistering", {
          code: "INVALID_ARGUMENT",
          retryable: false,
        });
      this.#pendingUnregistrations.add(commandId);
      return this.#syncUnregistration(commandId, command)
        .then(() => {
          this.#pendingUnregistrations.delete(commandId);
          if (this.#commands.get(commandId) === command) {
            this.#commands.delete(commandId);
            this.#release(command);
          }
          return rpcSuccess(undefined);
        })
        .catch((cause: unknown) => {
          this.#pendingUnregistrations.delete(commandId);
          return rpcFailure<undefined>(cause);
        });
    } catch (cause) {
      return Promise.resolve(rpcFailure<undefined>(cause));
    }
  }

  #assertConnected(): void {
    this.#assertLive();
    if (!this.#connected) throw disconnected();
  }

  #assertLive(): void {
    if (this.#disposed) throw disconnected();
  }

  #admitCommand(
    value: AppCommand,
    handler: CommandHandlerRpc,
  ): PendingRegistration {
    this.#assertConnected();
    const command = parseCommand(value);
    const commandId = `${this.#launch.identity.appId}/${command.id}`;
    if (
      this.#commands.size + this.#pendingCommands.size >= 128 ||
      this.#commands.has(commandId) ||
      this.#pendingCommands.has(commandId)
    )
      throw new AppError("Command already registered", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    const retainedCommand: RetainedCommand = {
      callback: duplicateHandler(handler),
      requests: new Set(),
      command,
    };
    this.#pendingCommands.set(commandId, retainedCommand);
    return { commandId, command: retainedCommand };
  }

  #discardPending(registration: PendingRegistration): void {
    const { commandId, command } = registration;
    if (this.#pendingCommands.get(commandId) !== command) return;
    this.#pendingCommands.delete(commandId);
    this.#release(command);
  }

  async #call(operation: () => Promise<void>) {
    return this.#answer(async () => {
      await operation();
      return undefined;
    });
  }

  async #answer<T>(operation: () => Promise<T>) {
    try {
      this.#assertConnected();
      return rpcSuccess(await operation());
    } catch (cause) {
      return rpcFailure<T>(cause);
    }
  }

  #registerPendingCommand(registration: PendingRegistration): Promise<void> {
    const { commandId, command } = registration;
    return this.#enqueueSync(commandId, async () => {
      this.#assertConnected();
      if (this.#pendingCommands.get(commandId) !== command)
        throw disconnected();
      const next = new Map(this.#commands);
      next.set(commandId, command);
      try {
        await this.#applyCommands(next);
      } catch (cause) {
        this.#discardPending(registration);
        throw cause;
      }
      if (this.#disposed || this.#pendingCommands.get(commandId) !== command)
        throw disconnected();
      this.#pendingCommands.delete(commandId);
      this.#commands.set(commandId, command);
    });
  }

  #syncUnregistration(
    commandId: string,
    command: RetainedCommand,
  ): Promise<void> {
    return this.#enqueueSync(commandId, async () => {
      this.#assertConnected();
      if (this.#commands.get(commandId) !== command) throw disconnected();
      const next = new Map(this.#commands);
      next.delete(commandId);
      try {
        await this.#applyCommands(next, next);
      } catch (cause) {
        if (this.#commands.get(commandId) === command) {
          this.#commands.delete(commandId);
          this.#release(command);
        }
        throw cause;
      }
    });
  }

  #enqueueSync(
    commandId: string,
    operation: () => Promise<void>,
  ): Promise<void> {
    const queued = this.#sync.then(operation);
    this.#sync = queued.catch((cause: unknown) => {
      // Closing an App ends its queued command changes; the caller still hears
      // DISCONNECTED, but nothing failed.
      if (
        this.#disposed &&
        cause instanceof AppError &&
        cause.code === "DISCONNECTED"
      )
        return;
      reportCatchFailure("host.command-sync", cause, commandId);
    });
    return queued;
  }

  async #applyCommands(
    next: Map<string, RetainedCommand>,
    recovery = this.#commands,
  ): Promise<void> {
    const commands = [...next.values()].map((retained) => retained.command);
    if (this.#contribution === undefined) {
      if (commands.length === 0) return;
      await this.#registerContribution(commands);
      return;
    }
    const contribution = this.#contribution;
    try {
      contribution.update(commands);
      if (this.#disposed || this.#contribution !== contribution)
        throw disconnected();
    } catch (cause) {
      this.#releaseContribution();
      try {
        await this.#registerContribution(
          [...recovery.values()].map((retained) => retained.command),
        );
      } catch (recoveryCause) {
        this.#abandonCommands();
        this.#onFatal?.();
        throw recoveryCause;
      }
      throw cause;
    }
  }

  async #registerContribution(commands: readonly AppCommand[]): Promise<void> {
    if (commands.length === 0) return;
    const contribution = await this.#handlers.registerCommands({
      commands,
      agentAuthority: this.#agentAuthority,
      invoke: (id, input) => {
        const commandId = `${this.#launch.identity.appId}/${id}`;
        const command = this.#commands.get(commandId);
        if (command === undefined) throw disconnected();
        return this.#agentAuthority.run(input.origin, () =>
          this.#invoke(command.callback, commandId, input),
        );
      },
    });
    if (!Predicate.isObject(contribution))
      throw new AppError("Host command registration returned no lease", {
        code: "HOST_FAILURE",
        retryable: false,
      });
    if (
      !Predicate.isFunction(contribution.update) ||
      !Predicate.isFunction(contribution.dispose)
    ) {
      throw new AppError(
        "Host command registration returned an invalid lease",
        {
          code: "HOST_FAILURE",
          retryable: false,
        },
      );
    }
    if (this.#disposed || !this.#connected) {
      contribution.dispose();
      throw disconnected();
    }
    this.#contribution = contribution;
  }

  #abandonCommands(): void {
    for (const command of this.#commands.values()) this.#release(command);
    this.#commands.clear();
    for (const command of this.#pendingCommands.values())
      this.#release(command);
    this.#pendingCommands.clear();
    this.#pendingUnregistrations.clear();
  }

  #cancel(callback: RetainedCommandHandler, requestId: string): void {
    try {
      void callRpc(callback.cancel(requestId), parseVoidResult).catch(
        (cause: unknown) => {
          console.warn("App host command cancellation failed", cause);
          this.#onFatal?.();
        },
      );
    } catch (cause) {
      console.warn("App host command cancellation failed", cause);
      this.#onFatal?.();
    }
  }

  async #invoke(
    callback: RetainedCommandHandler,
    commandId: string,
    input: {
      readonly arguments?: WhistleJsonValue;
      readonly origin: WhistleExecutionOrigin;
      readonly signal?: AbortSignal;
    },
  ): Promise<WhistleJsonValue | undefined> {
    this.#assertConnected();
    const command = this.#commands.get(commandId);
    if (command?.callback !== callback) throw disconnected();
    if (command.requests.size >= 64) {
      throw new AppError("Too many command requests", {
        code: "HOST_FAILURE",
        retryable: true,
      });
    }
    if (input.signal?.aborted) throw cancelled();
    const requestId = newRequestId();
    command.requests.add(requestId);
    const cancel = (): void => {
      this.#cancel(callback, requestId);
    };
    input.signal?.addEventListener("abort", cancel, { once: true });
    try {
      const invocation: CommandInvocationWire = {
        commandId,
        origin: input.origin,
        requestId,
      };
      if (input.arguments !== undefined)
        Object.assign(invocation, { arguments: input.arguments });
      const outcome = await callRpc(
        callback.invoke(invocation),
        parseCommandResultRpc,
      );
      if (outcome.status === "failed")
        throw new WhistleActionError(
          outcome.error.code,
          outcome.error.message,
          outcome.error.details,
        );
      return outcome.result;
    } finally {
      input.signal?.removeEventListener("abort", cancel);
      command.requests.delete(requestId);
    }
  }

  #release(command: RetainedCommand): void {
    for (const requestId of command.requests)
      this.#cancel(command.callback, requestId);
    command.requests.clear();
    disposeRpcValue(command.callback);
  }

  #releaseContribution(): void {
    const contribution = this.#contribution;
    this.#contribution = undefined;
    if (contribution === undefined) return;
    try {
      contribution.dispose();
    } catch (cause) {
      console.warn("App host command contribution cleanup failed", cause);
    }
  }
}

class PendingHostMount {
  #gate: TerminalGate;
  #host: AppHost | undefined;
  #offered: AppProtocolVersion | undefined;
  #offerTimer: ReturnType<typeof setTimeout> | undefined;
  #reject: ((error: AppError) => void) | undefined;
  #resolve: ((host: AppHost) => void) | undefined;

  constructor(
    readonly options: ConnectAppHostOptions,
    readonly origin: string,
  ) {
    this.#gate = createTerminalGate({
      dispose: () => {
        this.#disposeHost();
      },
      onDisconnect: options.handlers.onDisconnect,
      reject: (error) => this.#reject?.(error),
      release: () => {
        this.#releaseMount();
      },
    });
  }

  start(): Promise<AppHost> {
    return new Promise<AppHost>((resolve, reject) => {
      this.#resolve = resolve;
      this.#reject = reject;
      this.options.hostWindow.addEventListener("message", this.#onMessage);
      this.options.signal?.addEventListener("abort", this.#onAbort, {
        once: true,
      });
    });
  }

  #disposeHost(): void {
    try {
      this.#host?.dispose();
    } finally {
      this.#releaseMount();
    }
  }

  #fail(error: AppError): void {
    this.#stopWaiting();
    // Publication is a one-way door. A failure after it must use the
    // terminal path so disposal and notification remain exactly-once.
    if (this.#gate.isPublished()) this.#gate.unexpected();
    else this.#gate.failBeforePublication(error);
  }

  #onAbort = (): void => {
    this.#fail(cancelled());
  };

  #onMessage = (event: MessageEvent<unknown>): void => {
    if (!isReadyMessage(event.data)) return;
    performance.mark("fungi.app-open.host-ready-received");
    if (event.source !== this.options.appWindow) return;
    if (event.origin !== this.origin) {
      this.#fail(identityError());
      return;
    }
    if (event.ports.length !== 0) {
      this.#fail(protocolError("The app ready message transferred a port"));
      return;
    }
    try {
      const { protocolVersion } = parseReady(event.data);
      if (protocolVersion !== APP_PROTOCOL_VERSION) {
        // An App offers its highest protocol first and resends the whole batch
        // while it waits, so a lower offer may be the tail of a batch whose head
        // arrived before this listener attached. Hold the best offer for one
        // resend cycle so a newer peer is never latched at an older protocol.
        // A v2 or v3 App therefore connects READY_OFFER_WINDOW_MS after its
        // ready; if the frame document is replaced in that gap, the epoch abort
        // clears the timer.
        if (protocolVersion > (this.#offered ?? 0))
          this.#offered = protocolVersion;
        this.#offerTimer ??= setTimeout(() => {
          this.#connectOffered();
        }, READY_OFFER_WINDOW_MS);
        return;
      }
      this.#connect(protocolVersion);
    } catch (cause) {
      this.#fail(toProtocolError(cause));
    }
  };

  #connectOffered(): void {
    try {
      if (this.#offered !== undefined) this.#connect(this.#offered);
    } catch (cause) {
      this.#fail(toProtocolError(cause));
    }
  }

  #connect(protocolVersion: AppProtocolVersion): void {
    this.#stopReady();
    performance.mark("fungi.app-open.host-connect-sent");
    const session = this.#openSession(protocolVersion);
    this.#postConnect(session.target.epoch, session.transfer, protocolVersion);
    this.#probe(session.client, session.target);
  }

  #openSession(protocolVersion: AppProtocolVersion) {
    const channel = new MessageChannel();
    const target = new MountedHost(
      this.options.launch,
      this.options.handlers,
      newEpoch(),
      protocolVersion,
    );
    const client = newMessagePortRpcSession<AppClientRpc>(
      channel.port1,
      target,
    );
    this.#host = createHost({
      client,
      onBroken: () => {
        this.#gate.unexpected();
      },
      onDisposed: () => {
        this.#gate.release();
        this.#releaseMount();
      },
      onGracefulDisconnect: () => this.#gate.graceful(),
      port: channel.port1,
      target,
    });
    target.onConnected(() => {
      this.#publish();
    });
    return { client, port: channel.port1, target, transfer: channel.port2 };
  }

  #postConnect(
    epoch: string,
    transfer: MessagePort,
    protocolVersion: AppProtocolVersion,
  ): void {
    this.options.appWindow.postMessage(
      {
        epoch,
        protocolVersion,
        type: APP_CONNECT_TYPE,
      },
      // Opaque sandbox origins cannot be named as a postMessage target. The
      // ready door above still binds this transfer to the exact iframe Window.
      this.origin === "null" ? "*" : this.origin,
      [transfer],
    );
  }

  #probe(client: RpcStubType<AppClientRpc>, target: MountedHost): void {
    void callRpc(
      client.updateContext(
        contextForPeer(
          parseContextFact(this.options.launch.context),
          target.protocolVersion,
        ),
      ),
      parseVoidResult,
    ).catch((cause: unknown) => {
      if (this.#gate.isPublished()) this.#gate.unexpected();
      else this.#fail(cause instanceof AppError ? cause : disconnected());
    });
  }

  #publish(): void {
    if (!this.#host || !this.#gate.publish()) return;
    performance.mark("fungi.app-open.host-connected");
    this.#stopWaiting();
    this.#resolve?.(this.#host);
  }

  #releaseMount(): void {
    if (liveMounts.get(this.options.appWindow) === this)
      liveMounts.delete(this.options.appWindow);
  }

  #stopReady(): void {
    clearTimeout(this.#offerTimer);
    this.#offerTimer = undefined;
    this.options.hostWindow.removeEventListener("message", this.#onMessage);
  }

  #stopWaiting(): void {
    this.#stopReady();
    this.options.signal?.removeEventListener("abort", this.#onAbort);
  }
}

/** The host-only adapter owns iframe authentication and the hidden Cap'n Web epoch. */
export function connectAppHost(
  options: ConnectAppHostOptions,
): Promise<AppHost> {
  const origin = expectedOrigin(options.expectedAppOrigin);
  if (!origin) return Promise.reject(invalidOrigin());
  if (options.signal?.aborted) return Promise.reject(cancelled());
  if (liveMounts.has(options.appWindow))
    return Promise.reject(alreadyMounted());
  const mount = new PendingHostMount(options, origin);
  liveMounts.set(options.appWindow, mount);
  return mount.start();
}

function alreadyMounted(): AppError {
  return new AppError("An app host is already live for this iframe", {
    code: "IDENTITY",
    retryable: false,
  });
}

function cancelled(): AppError {
  return new AppError("App host connection was cancelled", {
    code: "CANCELLED",
    retryable: false,
  });
}

function createFactUpdater(
  assertLive: () => void,
): <T>(
  send: (fact: VersionedFact<T>) => Promise<RpcResult<void>>,
  fact: AppHostFact<T>,
  parse: ReturnType<
    typeof Schema.decodeUnknownSync<Schema.Decoder<VersionedFact<T>>>
  >,
) => Promise<void> {
  return async <T>(
    send: (fact: VersionedFact<T>) => Promise<RpcResult<void>>,
    fact: AppHostFact<T>,
    parse: ReturnType<
      typeof Schema.decodeUnknownSync<Schema.Decoder<VersionedFact<T>>>
    >,
  ): Promise<void> => {
    assertLive();
    await callRpc(send(parse(fact)), parseVoidResult);
  };
}

/** One projection for bootstrap, probe, updates and reconfiguration on both hosts. */
function contextForPeer(
  fact: AppHostFact<AppContext>,
  protocolVersion: AppProtocolVersion,
): VersionedFact<AppContext> {
  if (protocolVersion >= 4) return fact;
  const value = { ...fact.value };
  // Protocol 2 predates computerName.
  if (protocolVersion === 2) delete value.computerName;
  // Protocols 2 and 3 have strict setup grammars that predate the Team's setup
  // completion and a queued first Computer; they are sent only the facts they
  // know.
  const setup = value.setup;
  if (setup !== undefined)
    value.setup = {
      models: setup.models,
      media: setup.media,
      git: setup.git,
      terminal: setup.terminal,
      ...(setup.terminalReason !== undefined && {
        terminalReason: setup.terminalReason,
      }),
    };
  return { version: fact.version, value };
}

function createHost(options: {
  readonly client: RpcStubType<AppClientRpc>;
  readonly onBroken: () => void;
  readonly onDisposed: () => void;
  readonly onGracefulDisconnect: () => Promise<void>;
  readonly port: MessagePort;
  readonly target: MountedHost;
}): AppHost {
  let disposed = false;
  let broken = false;
  const assertLive = (): void => {
    if (disposed) throw disconnected();
  };
  const dispose = createHostDisposer(
    options,
    () => disposed,
    (value) => {
      disposed = value;
    },
  );
  const onBroken = (): void => {
    broken = true;
    try {
      options.onBroken();
    } finally {
      dispose();
    }
  };
  options.target.onFatal(onBroken);
  options.client.onRpcBroken(onBroken);
  const update = createFactUpdater(assertLive);
  return Object.freeze({
    get automaticClose() {
      return options.target.supportsAutomaticClose();
    },
    get silentClose() {
      return options.target.supportsSilentClose();
    },
    disconnect: (error?: AppError) =>
      disconnectHost(error, assertLive, options, dispose),
    dispose: () => {
      if (disposed) return;
      try {
        // Queue the existing close notification before shutting down the port.
        // Releasing its native RpcPromise cancels the acknowledgement without
        // leaving an unobserved JavaScript rejection or delaying local cleanup.
        if (!broken) disposeRpcValue(options.client.disconnect());
      } finally {
        dispose();
      }
    },
    requestClose: async (mode) => {
      assertLive();
      // Older clients ignore unknown arguments and can open an ordinary dialog.
      if (mode === "automatic" && !options.target.supportsAutomaticClose())
        return false;
      if (mode === "silent" && !options.target.supportsSilentClose())
        return false;
      const decision = await callRpc(
        options.client.requestClose(mode),
        parseCloseDecisionResult,
      );
      // A client that predates guarded replacements answers true even without a guard.
      return mode === undefined ? decision === true : decision === "guarded";
    },
    requestUpdate: async (mode) => {
      assertLive();
      // An older client never receives a mode it does not know.
      if (mode === "silent" && !options.target.supportsSilentClose())
        return undefined;
      const decision = await callRpc(
        options.client.requestClose(
          options.target.supportsCloseSafety() ? (mode ?? "update") : undefined,
        ),
        parseCloseDecisionResult,
      );
      if (decision === false) return false;
      return options.target.supportsCloseSafety() && decision === "guarded"
        ? true
        : undefined;
    },
    recoverUnsavedText: async () => {
      assertLive();
      return await callRpc(
        options.client.recoverUnsavedText(),
        parseUnsavedTextResult,
      );
    },
    requestBack: async () => {
      assertLive();
      return await callRpc(
        options.client.requestBack(),
        parseBackDecisionResult,
      );
    },
    requestForward: async () => {
      assertLive();
      return await callRpc(
        options.client.requestForward(),
        parseBackDecisionResult,
      );
    },
    activateNavigation: async (activation: AppNavigationActivation) => {
      assertLive();
      return await callRpc(
        options.client.activateNavigation(
          parseNavigationActivation(activation),
        ),
        parseBackDecisionResult,
      );
    },
    activateStatus: async (action: AppStatusAction) => {
      assertLive();
      return await callRpc(
        options.client.activateStatus(parseStatusAction(action)),
        parseBackDecisionResult,
      );
    },
    activateNotice: async (action: NoticeActivation) => {
      assertLive();
      // A protocol 2 to 4 App never declared notice actions, so none can reach it.
      if (options.target.protocolVersion < 5) return false;
      return await callRpc(
        options.client.activateNotice(parseNoticeActivation(action)),
        parseBackDecisionResult,
      );
    },
    updateContext: (fact: AppHostFact<AppContext>) =>
      update(
        (fact) =>
          options.client.updateContext(
            contextForPeer(fact, options.target.protocolVersion),
          ),
        fact,
        parseContextFact,
      ),
    reconfigure: async (value: AppHostReconfiguration) => {
      assertLive();
      const context = contextForPeer(
        parseContextFact(value.context),
        options.target.protocolVersion,
      );
      const capabilities: AppHostReconfigurationWire = {
        capabilities: value.capabilities,
        context,
      };
      options.target[observeAgentAuthority](value.capabilities);
      await callRpc(options.client.reconfigure(capabilities), parseVoidResult);
    },
    updateLifecycle: (fact: AppHostFact<"connected" | "suspended">) =>
      update(
        (fact) => options.client.updateLifecycle(fact),
        fact,
        parseHostLifecycleFact,
      ),
    updateReservedChords: (
      fact: AppHostFact<readonly AppHostReservedChord[]>,
    ) =>
      update(
        (fact) => options.client.updateReservedChords(fact),
        fact,
        parseReservedChordsFact,
      ),
    updateTheme: (fact: AppHostFact<string>) =>
      update((fact) => options.client.updateTheme(fact), fact, parseThemeFact),
  });
}

function createHostDisposer(
  options: {
    readonly client: RpcStubType<AppClientRpc>;
    readonly onDisposed: () => void;
    readonly port: MessagePort;
    readonly target: MountedHost;
  },
  isDisposed: () => boolean,
  setDisposed: (value: boolean) => void,
): () => void {
  return (): void => {
    if (isDisposed()) return;
    setDisposed(true);
    // Mark the private epoch terminal before closing transport; Cap'n Web may
    // synchronously report the close as a break.
    options.onDisposed();
    try {
      options.target[Symbol.dispose]();
    } finally {
      disposeRpcValue(options.client);
      options.port.close();
    }
  };
}

function disconnected(): AppError {
  return new AppError("The app host is disconnected", {
    code: "DISCONNECTED",
    retryable: true,
  });
}

function duplicateHandler(value: CommandHandlerRpc): RetainedCommandHandler {
  if (!Schema.is(retainedCommandHandlerSchema)(value)) {
    throw new AppError("Command callback is invalid", {
      code: "PROTOCOL",
      retryable: false,
    });
  }
  return value.dup();
}

function expectedOrigin(value: string): string | undefined {
  if (value === "null") return value;
  if (!URL.canParse(value)) return undefined;
  const origin = new URL(value).origin;
  return origin === value ? origin : undefined;
}

const isReadyMessage = Schema.is(
  Schema.Struct({
    type: Schema.Literals([
      APP_READY_TYPE,
      APP_READY_V4_TYPE,
      APP_READY_V3_TYPE,
      APP_READY_V2_TYPE,
    ]),
  }),
);

function identityError(): AppError {
  return new AppError("The app connection identity is invalid", {
    code: "IDENTITY",
    retryable: false,
  });
}

function invalidOrigin(): AppError {
  return new AppError("expectedAppOrigin must be an origin", {
    code: "INVALID_ARGUMENT",
    retryable: false,
  });
}

function newEpoch(): string {
  return randomToken(24);
}

function newRequestId(): string {
  return randomToken(18);
}

function protocolError(message: string): AppError {
  return new AppError(message, { code: "PROTOCOL", retryable: false });
}

function randomToken(bytesLength: number): string {
  const bytes = new Uint8Array(bytesLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function toProtocolError(cause: unknown): AppError {
  return cause instanceof AppError
    ? cause
    : protocolError("Unable to establish the app host");
}

/** The WebSocket surface a host page opens for the App. */
export type AppRegionSocket = Pick<
  WebSocket,
  "send" | "close" | "addEventListener" | "readyState"
>;

const regionFrameSchema = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter(
      (data) =>
        new TextEncoder().encode(data).byteLength <= maxAppRegionMessageBytes,
    ),
  ),
);
const decodeRegionFrame = Schema.decodeUnknownOption(regionFrameSchema);

// Live RPC targets remain opaque in public declarations, as Agar host grants do.
const RegionTarget: new () => object = RpcTarget;

/**
 * Host side of {@link appRegion}: the host page opens each socket itself with
 * its own admission, so no credential or URL ever reaches the App.
 */
export class AppRegionHost extends RegionTarget {
  readonly #open: () => AppRegionSocket | Promise<AppRegionSocket>;
  constructor(open: () => AppRegionSocket | Promise<AppRegionSocket>) {
    super();
    this.#open = open;
  }
  /** Open one socket with the host's current admission; resolves once it is open. */
  async connect(): Promise<AppRegionConnection> {
    // The host re-reads its current admission for every connection.
    const socket = await this.#open();
    if (socket.readyState === 1) return new AppRegionSocketHost(socket);
    if (socket.readyState > 1) throw new Error("App Region connection refused");
    return new Promise((resolve, reject) => {
      socket.addEventListener(
        "open",
        () => {
          resolve(new AppRegionSocketHost(socket));
        },
        {
          once: true,
        },
      );
      socket.addEventListener(
        "close",
        () => {
          reject(new Error("App Region connection refused"));
        },
        { once: true },
      );
    });
  }
}

/** One open Region socket, held by the host page. */
class AppRegionSocketHost extends RegionTarget implements AppRegionConnection {
  readonly #socket: AppRegionSocket;
  readonly #messages: ReadableStream<string>;
  constructor(socket: AppRegionSocket) {
    super();
    this.#socket = socket;
    this.#messages = new ReadableStream<string>({
      start(controller) {
        socket.addEventListener("message", (event) => {
          // Only bounded text frames reach the App; others are dropped.
          const frame = decodeRegionFrame(event.data);
          if (frame._tag === "Some") controller.enqueue(frame.value);
        });
        socket.addEventListener(
          "close",
          () => {
            controller.close();
          },
          { once: true },
        );
      },
    });
  }
  messages(): Promise<ReadableStream<string>> {
    return Promise.resolve(this.#messages);
  }
  send(data: string): Promise<void> {
    this.#socket.send(Schema.decodeUnknownSync(regionFrameSchema)(data));
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.#socket.close(1000, "Closed by App");
    return Promise.resolve();
  }
  [Symbol.dispose](): void {
    this.#socket.close(1000, "Released by App");
  }
}

/** The host window facts a focus check reads. */
export type FocusWindow = {
  readonly document: {
    readonly activeElement: Element | null;
    hasFocus(): boolean;
  };
  requestAnimationFrame(callback: () => void): number;
};

/**
 * Whether the host itself sees `frame` hold keyboard focus. An App's focus
 * report is only a hint: any guest can send one with no user gesture, so a host
 * raises a window only for focus it can observe. The page must hold focus too,
 * so a window raised another way (a keyboard switcher, a reserved chord) is not
 * pulled back by its guest. The browser moves the parent's `activeElement` a
 * little after the child's own focus event, so this looks now and then on each
 * of the next few animation frames.
 */
export function frameHoldsFocus(
  frame: Element,
  hostWindow: FocusWindow,
  frames = 8,
): Promise<boolean> {
  const held = () =>
    hostWindow.document.activeElement === frame &&
    hostWindow.document.hasFocus();
  if (held()) return Promise.resolve(true);
  return new Promise((answer) => {
    let remaining = frames;
    const look = () => {
      if (held()) answer(true);
      else if (--remaining <= 0) answer(false);
      else hostWindow.requestAnimationFrame(look);
    };
    hostWindow.requestAnimationFrame(look);
  });
}

/**
 * One App mount's focus raiser. Each report asks to raise, but only one check
 * is ever pending: a report that arrives meanwhile joins it, so a guest sending
 * reports while the page is hidden cannot pile up animation-frame loops.
 */
export function frameFocusRaiser(
  frame: Element,
  hostWindow: FocusWindow,
  raise: () => void,
  frames = 8,
): () => void {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    void frameHoldsFocus(frame, hostWindow, frames).then((held) => {
      pending = false;
      if (held) raise();
    });
  };
}

export {
  ComputerReadFileHost,
  type ComputerReadFilePort,
} from "./computer-read-file-host.js";

export {
  PageFrameHost,
  type PageFrameHostOptions,
  type PageViewPort,
} from "./page-frame-host.js";

export {
  AppOpenHost,
  AppOpenController,
  type AppOpenHostOptions,
} from "./app-open-host.js";
export {
  createAgentPageHandle,
  AgentPageTransport,
  type AgentPagePort,
} from "./agent-page-host.js";
