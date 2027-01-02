import { creditNoticeFactsSchema } from "../failure.js";
import { appOpenRequestSchema } from "./app-open-request.js";
import { sigilNames } from "@fungi.computer/sigils/names";
import { boundedText, decoder } from "./decode.js";
import { RpcStub, RpcTarget } from "@fungi.computer/capnweb";
/**
 * The protocol owns its boundary parsing. Values leave this module as copied,
 * frozen app data; live Cap'n Web references remain outside these schemas.
 */
import * as Schema from "effect/Schema";
import * as Result from "effect/Result";
import { flow } from "effect/Function";

import type { AppCommand, AppCommandInvocation } from "../commands.js";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  parseCommandDefinition,
  parseJsonValue,
} from "@fungi.computer/whistle/wire";
import type {
  AppContext,
  AppSetup,
  AppIdentity,
  AppLifecycle,
  FocusState,
  SetupNeed,
  SetupOutcome,
} from "../lifecycle.js";
import type {
  AppBrowserAction,
  AppFileSave,
  AppFileDownload,
  AppBrowserActionRefusal,
  AppBrowserActionOutcome,
  AgentActivity,
  ApprovalPreview,
  AgentSessionSelection,
  AppPermissionOutcome,
  AppRight,
  AppPermissionRequest,
  FileNavigationInput,
} from "../ui.js";
import {
  APP_BROWSER_SAVE_MAX_BYTES,
  APP_BROWSER_COPY_MAX_BYTES,
} from "../ui.js";
import { fromData } from "./failure-core.js";
import type {
  CapabilityGrantWire,
  AppHostReconfigurationWire,
  CommandInvocationResultWire,
  HostBootstrapWire,
  NavigationStateWire,
  RegisteredCommandWire,
} from "./protocol.js";
import type { RpcResult } from "./result.js";
import {
  APP_NAVIGATION_CONTRACT_VERSION,
  APP_NAVIGATION_CRUMBS_MAX,
  APP_NAVIGATION_LABEL_MAX,
  APP_NAVIGATION_MENU_MAX,
  APP_NAVIGATION_PRIMARY_MAX,
  APP_NAVIGATION_SIBLINGS_MAX,
  APP_NAVIGATION_STATUS_MAX,
  APP_NAVIGATION_TITLE_MAX,
  APP_NAVIGATION_VIEWS_MAX,
  type AppCrumb,
  type AppHeaderCommand,
  type AppHeaderStatus,
  type AppNavigationActivation,
  type AppNavigationState,
  type AppUnsavedText,
} from "../window.js";

import { AppError } from "../errors.js";
import { parseFailure } from "@fungi.computer/whistle/wire";
import {
  APP_CONNECT_TYPE,
  APP_PROTOCOL_VERSION,
  APP_PROTOCOL_VERSIONS,
  APP_ACTIVATION_TYPE,
  APP_READY_TYPE,
  APP_READY_V2_TYPE,
  APP_READY_V3_TYPE,
  APP_READY_V4_TYPE,
  type AppConnectMessage,
  type AppReadyMessage,
  type CommandInvocationWire,
  type ConnectRequestWire,
  type ReservedChord,
  type VersionedFact,
} from "./protocol.js";

const boundedOptionalText = (maximum: number) =>
  Schema.optional(boundedText(maximum));
const safeInteger = Schema.Number.pipe(
  Schema.check(Schema.isInt()),
  Schema.check(
    Schema.makeFilter(Number.isSafeInteger, {
      message: "Expected a safe integer",
    }),
  ),
);
const nonNegativeInteger = safeInteger.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0)),
);
const positiveVersion = safeInteger.pipe(Schema.check(Schema.isGreaterThan(0)));
const identitySchema = Schema.Struct({
  appId: boundedText(160),
  releaseId: boundedText(160),
  surfaceId: boundedText(160),
});
const focusSchema = Schema.Struct({
  editing: Schema.Boolean,
  surface: Schema.Union([boundedText(160), Schema.Null]),
});
const rightState = Schema.optionalKey(Schema.Literals(["granted", "missing"]));
/** A strict struct, so an unknown right name is refused rather than ignored. */
const permissionsSchema = Schema.Struct({
  "agent.list": rightState,
  "agent.manage": rightState,
  "agent.read": rightState,
  "agent.send": rightState,
  "computer.list": rightState,
  "computer.readFile": rightState,
  "computer.writeFile": rightState,
  "computer.execute": rightState,
  "computer.create": rightState,
  "git.repository": rightState,
  "workflow.publish": rightState,
  "workflow.arm": rightState,
  "workflow.run": rightState,
  "app.events.emit": rightState,
  "llm.generation": rightState,
  "media.generation": rightState,
  "media.share": rightState,
} satisfies Record<AppRight, typeof rightState>);
const setupStateSchema = Schema.Literals(["ready", "missing", "unknown"]);
const setupSchema = Schema.Struct({
  completion: Schema.optional(
    Schema.Literals(["unknown", "pending", "finished"]),
  ),
  models: setupStateSchema,
  media: setupStateSchema,
  git: setupStateSchema,
  terminal: Schema.Literals(["ready", "exec-only", "missing", "unknown"]),
  terminalReason: Schema.optional(Schema.String),
  computer: Schema.optional(
    Schema.Struct({
      state: Schema.Literal("queued"),
      position: Schema.Number.pipe(
        Schema.check(Schema.isInt()),
        Schema.check(Schema.isGreaterThan(0)),
      ),
    }),
  ),
});
const setupOpenSchema = Schema.Literals(["model", "media", "git", "computer"]);
const setupOutcomeSchema = Schema.Literals(["opened", "unavailable"]);
const contextSchema = Schema.Struct({
  computerId: Schema.Union([boundedText(256), Schema.Null]),
  computerName: Schema.optional(Schema.NullOr(Schema.String)),
  teamHasComputers: Schema.optional(Schema.NullOr(Schema.Boolean)),
  computerAccessGranted: Schema.optional(Schema.Boolean),
  setup: Schema.optional(setupSchema),
  permissions: Schema.optional(permissionsSchema),
  focus: focusSchema,
  openRequest: Schema.Union([Schema.Null, appOpenRequestSchema]),
  visibility: Schema.Literals(["visible", "hidden"]),
});
type DecodedAppContext = Omit<
  Mutable<AppContext>,
  "teamHasComputers" | "computerAccessGranted" | "setup" | "permissions"
> &
  Pick<
    Partial<Mutable<AppContext>>,
    "teamHasComputers" | "computerAccessGranted" | "setup" | "permissions"
  >;
type Mutable<Value> = { -readonly [Key in keyof Value]: Value[Key] };
const lifecycleSchema = Schema.Literals([
  "connecting",
  "connected",
  "suspended",
  "disconnected",
  "disposing",
  "disposed",
]);
const chordSchema = Schema.Struct({
  altKey: Schema.Boolean,
  ctrlKey: Schema.Boolean,
  id: boundedText(160),
  key: boundedText(64),
  metaKey: Schema.Boolean,
  shiftKey: Schema.Boolean,
});
const commandSchema = Schema.Struct({
  action: Schema.optional(Schema.Unknown),
  availability: Schema.optional(Schema.Unknown),
  category: boundedText(160),
  description: boundedOptionalText(512),
  id: boundedText(160),
  projections: Schema.optional(Schema.Unknown),
  title: boundedText(160),
});
const commandInvocationSchema = Schema.Struct({
  arguments: Schema.optional(Schema.Unknown),
  commandId: boundedText(321),
  origin: Schema.Literals([
    "agent",
    "browser",
    "keyboard",
    "menu",
    "palette",
    "programmatic",
    "slash",
    "terminal",
  ]),
  requestId: boundedText(160),
});
const commandResultWireSchema = Schema.Union([
  Schema.Struct({
    result: Schema.optional(Schema.Unknown),
    status: Schema.Literal("handled"),
  }),
  Schema.Struct({
    error: Schema.Unknown,
    status: Schema.Literal("failed"),
  }),
]);
type CommandMetadataInput = {
  category: string;
  id: string;
  title: string;
  action?: unknown;
  availability?: unknown;
  description?: string;
  projections?: unknown;
};
const navigationSchema = Schema.Struct({
  computerId: boundedText(256),
  path: boundedText(1024),
});
const navigationTitleSchema = boundedText(APP_NAVIGATION_TITLE_MAX).pipe(
  Schema.check(
    Schema.makeFilter((title: string) => title.trim() === title, {
      message: "Expected a trimmed title",
    }),
  ),
);
const navigationIdSchema = boundedText(64);
const navigationLabelSchema = boundedText(APP_NAVIGATION_LABEL_MAX);
/** Ids name what a person used; repeats would make an activation ambiguous. */
const uniqueIds = (items: readonly { readonly id: string }[]): boolean =>
  new Set(items.map((item) => item.id)).size === items.length;
const crumbSchema = Schema.Struct({
  id: navigationIdSchema,
  label: navigationLabelSchema,
  siblings: Schema.optional(
    Schema.Array(
      Schema.Struct({ id: navigationIdSchema, label: navigationLabelSchema }),
    ).pipe(
      Schema.check(Schema.isMaxLength(APP_NAVIGATION_SIBLINGS_MAX)),
      Schema.check(
        Schema.makeFilter(uniqueIds, {
          message: "Expected unique crumb sibling ids",
        }),
      ),
    ),
  ),
});
const headerCommandSchema = Schema.Struct({
  id: navigationIdSchema,
  label: navigationLabelSchema,
  icon: Schema.optional(Schema.Literals(["play", "folder"])),
  // The last published App release also sends "outline" and "ghost", which are
  // how every command but the main one now looks: `commandOf` leaves them out.
  variant: Schema.optional(Schema.Literals(["primary", "outline", "ghost"])),
  tone: Schema.optional(Schema.Literal("destructive")),
  statusTone: Schema.optional(
    Schema.Literals(["neutral", "info", "warning", "success", "error"]),
  ),
  disabled: Schema.optional(Schema.Boolean),
  expanded: Schema.optional(Schema.Boolean),
  hint: Schema.optional(navigationLabelSchema),
});
const commandsSchema = (maximum: number) =>
  Schema.Array(headerCommandSchema).pipe(
    Schema.check(Schema.isMaxLength(maximum)),
    Schema.check(
      Schema.makeFilter(uniqueIds, {
        message: "Expected unique header command ids",
      }),
    ),
  );
const headerStatusSchema = Schema.Struct({
  id: navigationIdSchema,
  label: navigationLabelSchema,
  presentation: Schema.optional(Schema.Literal("bead")),
  tone: Schema.optional(
    Schema.Literals(["neutral", "info", "warning", "success", "error"]),
  ),
});
const viewSchema = Schema.Struct({
  id: navigationIdSchema,
  label: navigationLabelSchema,
  icon: Schema.optional(Schema.Literals(sigilNames)),
  count: Schema.optional(nonNegativeInteger),
  hint: Schema.optional(navigationLabelSchema),
});
const navigationFields = {
  views: Schema.optional(
    Schema.Array(viewSchema).pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.check(Schema.isMaxLength(APP_NAVIGATION_VIEWS_MAX)),
      Schema.check(Schema.makeFilter(uniqueIds)),
    ),
  ),
  view: Schema.optional(navigationIdSchema),
  status: Schema.optional(
    Schema.Array(headerStatusSchema).pipe(
      Schema.check(Schema.isMaxLength(APP_NAVIGATION_STATUS_MAX)),
      Schema.check(
        Schema.makeFilter(uniqueIds, {
          message: "Expected unique header status ids",
        }),
      ),
    ),
  ),
  crumbs: Schema.optional(
    Schema.Array(crumbSchema).pipe(
      Schema.check(Schema.isMaxLength(APP_NAVIGATION_CRUMBS_MAX)),
      Schema.check(
        Schema.makeFilter(uniqueIds, { message: "Expected unique crumb ids" }),
      ),
    ),
  ),
  primary: Schema.optional(commandsSchema(APP_NAVIGATION_PRIMARY_MAX)),
  menu: Schema.optional(commandsSchema(APP_NAVIGATION_MENU_MAX)),
};
const validViews = (state: {
  readonly views?:
    readonly { readonly id: string; readonly label: string }[] | undefined;
  readonly view?: string | undefined;
  readonly crumbs?:
    | readonly {
        readonly siblings?:
          | readonly { readonly id: string; readonly label: string }[]
          | undefined;
      }[]
    | undefined;
}): boolean => {
  if (state.views === undefined) return state.view === undefined;
  return (
    state.views.some((item) => item.id === state.view) &&
    !state.crumbs?.some((crumb) =>
      crumb.siblings?.some((sibling) =>
        state.views?.some(
          (view) => view.id === sibling.id || view.label === sibling.label,
        ),
      ),
    )
  );
};
const navigationViewsCheck = Schema.makeFilter(validViews, {
  message: "Expected a selected view and no duplicate crumb switcher",
});
const navigationStateSchema = Schema.Struct({
  canGoBack: Schema.Boolean,
  canGoForward: Schema.Boolean,
  title: Schema.optional(navigationTitleSchema),
  ...navigationFields,
}).pipe(Schema.check(navigationViewsCheck));
const navigationStateWireSchema = Schema.Struct({
  contractVersion: Schema.Literal(APP_NAVIGATION_CONTRACT_VERSION),
  ...navigationStateSchema.fields,
}).pipe(Schema.check(navigationViewsCheck));
const navigationStateInputSchema = Schema.Struct({
  ...navigationStateSchema.fields,
  title: Schema.optional(Schema.String),
}).pipe(Schema.check(navigationViewsCheck));
const navigationActivationSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("view"), viewId: navigationIdSchema }),
  Schema.Struct({
    kind: Schema.Literal("crumb"),
    crumbId: navigationIdSchema,
    siblingId: Schema.optional(navigationIdSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("action"),
    actionId: navigationIdSchema,
  }),
]);
const agentSessionSelectionSchema = Schema.NullOr(
  Schema.Struct({
    agentId: boundedText(256),
    sessionId: boundedText(256),
  }),
);
const agentActivitySchema = Schema.NullOr(
  Schema.Struct({
    agentId: boundedText(256),
    sessionId: boundedText(256),
    phase: Schema.Literals([
      "idle",
      "typing",
      "sending",
      "queued",
      "thinking",
      "compacting",
      "tool",
      "responding",
      "waiting",
      "retrying",
      "done",
      "failed",
    ]),
    chosen: Schema.Boolean,
  }),
);
const operationList = <const Operations extends readonly [string, ...string[]]>(
  operations: Operations,
) =>
  Schema.optional(
    Schema.Array(Schema.Literals(operations)).pipe(
      Schema.check(Schema.isMaxLength(operations.length)),
    ),
  );
const permissionRequestSchema = Schema.Struct({
  agents: Schema.optional(
    Schema.Array(
      Schema.Literals([
        "agent.list",
        "agent.manage",
        "agent.read",
        "agent.send",
      ]),
    ).pipe(Schema.check(Schema.isMaxLength(4))),
  ),
  computers: Schema.optional(
    Schema.Array(
      Schema.Literals([
        "computer.list",
        "computer.readFile",
        "computer.writeFile",
        "computer.execute",
        "computer.create",
      ]),
    ).pipe(Schema.check(Schema.isMaxLength(5))),
  ),
  git: operationList(["git.repository"]),
  workflows: operationList([
    "workflow.publish",
    "workflow.arm",
    "workflow.run",
  ]),
  events: operationList(["app.events.emit"]),
  generation: operationList([
    "llm.generation",
    "media.generation",
    "media.share",
  ]),
});
const permissionOutcomeSchema = Schema.Literals([
  "granted",
  "declined",
  "customize",
]);
const readySchema = Schema.Union([
  Schema.Struct({
    protocolVersion: Schema.Literal(APP_PROTOCOL_VERSION),
    type: Schema.Literal(APP_READY_TYPE),
  }),
  Schema.Struct({
    protocolVersion: Schema.Literal(4),
    type: Schema.Literal(APP_READY_V4_TYPE),
  }),
  Schema.Struct({
    protocolVersion: Schema.Literal(3),
    type: Schema.Literal(APP_READY_V3_TYPE),
  }),
  Schema.Struct({
    protocolVersion: Schema.Literal(2),
    type: Schema.Literal(APP_READY_V2_TYPE),
  }),
]);
const connectSchema = Schema.Struct({
  epoch: boundedText(160),
  protocolVersion: Schema.Literals(APP_PROTOCOL_VERSIONS),
  type: Schema.Literal(APP_CONNECT_TYPE),
});
const connectRequestSchema = Schema.Struct({
  epoch: boundedText(160),
  protocolVersion: Schema.Literals(APP_PROTOCOL_VERSIONS),
});
// Native Cap’n Web decorates received object envelopes with this resource owner.
// Schema owns strict key validation; the returned domain projection omits the symbol.
const rpcOwner = { [Symbol.dispose]: Schema.optional(Schema.Unknown) };
const rpcEnvelopeSchema = Schema.Union([
  Schema.Struct({
    ...rpcOwner,
    ok: Schema.Literal(true),
    value: Schema.Unknown,
  }),
  Schema.Struct({
    ...rpcOwner,
    error: Schema.Unknown,
    ok: Schema.Literal(false),
  }),
]);

function frozen<T>(value: T): Readonly<T> {
  return Object.freeze(value);
}

/** Project a correlated wire command into the semantic input passed to its App handler. */
export function appInvocation(
  value: CommandInvocationWire,
  signal: AbortSignal,
): Readonly<AppCommandInvocation> {
  const argumentsValue =
    value.arguments === undefined ? undefined : parseJsonValue(value.arguments);
  const invocation: AppCommandInvocation = { origin: value.origin, signal };
  if (argumentsValue !== undefined)
    Object.assign(invocation, { arguments: argumentsValue });
  return frozen(invocation);
}

/** Decode bounded command metadata before admitting a host registration. */
export const parseCommand = decoder(
  commandSchema,
  (parsed): Readonly<AppCommand> => {
    const command: CommandMetadataInput = {
      category: parsed.category,
      id: parsed.id,
      title: parsed.title,
    };
    if (parsed.action !== undefined)
      Object.assign(command, {
        action: parsed.action,
      });
    if (parsed.availability !== undefined)
      Object.assign(command, {
        availability: parsed.availability,
      });
    if (parsed.description !== undefined)
      Object.assign(command, { description: parsed.description });
    if (parsed.projections !== undefined)
      Object.assign(command, {
        projections: parsed.projections,
      });
    return frozen(parseSemantic(() => parseCommandDefinition(command)));
  },
  "INVALID_ARGUMENT",
);
/** Decode a bounded host-issued command registration identity. */
export const parseCommandId = decoder(boundedText(321), (value) => value);
/** Decode the command identity, correlation and semantic input sent to an App handler. */
export const parseCommandInvocation = decoder(
  commandInvocationSchema,
  (value): Readonly<CommandInvocationWire> => {
    const argumentsValue =
      value.arguments === undefined
        ? undefined
        : parseJsonValue(value.arguments);
    const invocation: CommandInvocationWire = {
      commandId: value.commandId,
      origin: value.origin,
      requestId: value.requestId,
    };
    if (argumentsValue !== undefined)
      Object.assign(invocation, { arguments: argumentsValue });
    return frozen(invocation);
  },
);

/** Decode an action result without carrying executable or host-private data. */
export const parseCommandResult = decoder(
  Schema.Union([Schema.Undefined, Schema.Unknown]),
  (value): WhistleJsonValue | undefined =>
    value === undefined ? undefined : parseJsonValue(value),
);
/** Decode the host handshake message and negotiated iframe epoch. */
export const parseConnect = decoder(connectSchema, (value): AppConnectMessage =>
  frozen(value),
);
export const parseConnectRequest = decoder(
  connectRequestSchema,
  (value): ConnectRequestWire => frozen(value),
);
/** Decode the host's setup facts before publishing them to an App. */
export const parseAppSetup = decoder(setupSchema, (value): AppSetup =>
  frozen({ ...value }),
);

/** Decode the host’s current Computer, focus, visibility and open request. */
export const parseContext = decoder(
  contextSchema,
  (parsed): Readonly<AppContext> => {
    const context: DecodedAppContext = {
      computerId: parsed.computerId,
      focus: frozen({ ...parsed.focus }),
      openRequest:
        parsed.openRequest === null ? null : frozen({ ...parsed.openRequest }),
      visibility: parsed.visibility,
    };
    if (parsed.teamHasComputers !== undefined)
      context.teamHasComputers = parsed.teamHasComputers;
    if (parsed.computerName !== undefined)
      context.computerName = parsed.computerName;
    if (parsed.computerAccessGranted !== undefined)
      context.computerAccessGranted = parsed.computerAccessGranted;
    if (parsed.setup !== undefined) context.setup = frozen({ ...parsed.setup });
    if (parsed.permissions !== undefined)
      context.permissions = frozen({ ...parsed.permissions });
    return frozen(context);
  },
);
/** Decode the App’s focused surface and editing state. */
export const parseFocus = decoder(
  focusSchema,
  (value): Readonly<FocusState> => frozen({ ...value }),
  "INVALID_ARGUMENT",
);
/** Decode the admitted App, Release and surface identity. */
export const parseIdentity = decoder(
  identitySchema,
  (value): Readonly<AppIdentity> => frozen({ ...value }),
);
/** Decode a supported App connection lifecycle state. */
export const parseLifecycle = decoder(
  lifecycleSchema,
  (value): AppLifecycle => value,
);
/** Decode the host-facing Back, Forward and navigation report. */
export const parseNavigation = decoder(
  navigationSchema,
  (value): Readonly<FileNavigationInput> => frozen({ ...value }),
  "INVALID_ARGUMENT",
);
type DecodedCrumb = Schema.Schema.Type<typeof crumbSchema>;
type DecodedCommand = Schema.Schema.Type<typeof headerCommandSchema>;
type DecodedNavigation = {
  readonly views?: readonly Schema.Schema.Type<typeof viewSchema>[] | undefined;
  readonly view?: string | undefined;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly title?: string | undefined;
  readonly crumbs?: readonly DecodedCrumb[] | undefined;
  readonly primary?: readonly DecodedCommand[] | undefined;
  readonly menu?: readonly DecodedCommand[] | undefined;
  readonly status?: readonly DecodedStatus[] | undefined;
};
type DecodedStatus = Schema.Schema.Type<typeof headerStatusSchema>;
function statusOf(item: DecodedStatus): AppHeaderStatus {
  let copy: AppHeaderStatus = { id: item.id, label: item.label };
  if (item.presentation !== undefined)
    copy = { ...copy, presentation: item.presentation };
  if (item.tone !== undefined) copy = { ...copy, tone: item.tone };
  return frozen(copy);
}
function crumbOf(crumb: DecodedCrumb): AppCrumb {
  const copy: AppCrumb = { id: crumb.id, label: crumb.label };
  if (crumb.siblings === undefined) return frozen(copy);
  return frozen({
    ...copy,
    siblings: frozen(crumb.siblings.map((item) => frozen({ ...item }))),
  });
}
function commandOf(command: DecodedCommand): AppHeaderCommand {
  let copy: AppHeaderCommand = { id: command.id, label: command.label };
  if (command.icon !== undefined) copy = { ...copy, icon: command.icon };
  if (command.variant === "primary")
    copy = { ...copy, variant: command.variant };
  if (command.tone !== undefined) copy = { ...copy, tone: command.tone };
  if (command.statusTone !== undefined)
    copy = { ...copy, statusTone: command.statusTone };
  if (command.disabled !== undefined)
    copy = { ...copy, disabled: command.disabled };
  if (command.expanded !== undefined)
    copy = { ...copy, expanded: command.expanded };
  if (command.hint !== undefined) copy = { ...copy, hint: command.hint };
  return frozen(copy);
}
/** One report's fields, each present only when the App sent it. */
function navigationOf(value: DecodedNavigation): AppNavigationState {
  let state: AppNavigationState = {
    canGoBack: value.canGoBack,
    canGoForward: value.canGoForward,
  };
  if (value.views !== undefined)
    state = {
      ...state,
      views: frozen(value.views.map((item) => frozen({ ...item }))),
    };
  if (value.view !== undefined) state = { ...state, view: value.view };
  if (value.title !== undefined) state = { ...state, title: value.title };
  if (value.crumbs !== undefined)
    state = { ...state, crumbs: frozen(value.crumbs.map(crumbOf)) };
  if (value.primary !== undefined)
    state = { ...state, primary: frozen(value.primary.map(commandOf)) };
  if (value.menu !== undefined)
    state = { ...state, menu: frozen(value.menu.map(commandOf)) };
  if (value.status !== undefined)
    state = { ...state, status: frozen(value.status.map(statusOf)) };
  return frozen(state);
}
/** Host edge: one App report, projected without its contract version. */
export const parseNavigationState = decoder(
  navigationStateWireSchema,
  navigationOf,
  "INVALID_ARGUMENT",
);
/** Shell edge: the host's decoded navigation state, or its cleared state. */
export const parseNavigationRelay = decoder(
  Schema.NullOr(navigationStateSchema),
  (value): AppNavigationState | null =>
    value === null ? null : navigationOf(value),
  "INVALID_ARGUMENT",
);
/** App edge: trim the title, drop an empty one, then check the wire bounds. */
export const parseNavigationStateInput = decoder(
  navigationStateInputSchema,
  (value): NavigationStateWire => {
    const trimmed = value.title?.trim();
    return parseNavigationStateWire({
      ...navigationOf({
        ...value,
        title:
          trimmed === undefined || trimmed.length === 0 ? undefined : trimmed,
      }),
      contractVersion: APP_NAVIGATION_CONTRACT_VERSION,
    });
  },
  "INVALID_ARGUMENT",
);
const parseNavigationStateWire = decoder(
  navigationStateWireSchema,
  (value): NavigationStateWire =>
    frozen({
      ...navigationOf(value),
      contractVersion: APP_NAVIGATION_CONTRACT_VERSION,
    }),
  "INVALID_ARGUMENT",
);
/** Host to App: one crumb or command the person used. */
export const parseNavigationActivation = decoder(
  navigationActivationSchema,
  (value): AppNavigationActivation => {
    if (value.kind !== "crumb") return frozen({ ...value });
    return frozen(
      value.siblingId === undefined
        ? { kind: value.kind, crumbId: value.crumbId }
        : value,
    );
  },
  "INVALID_ARGUMENT",
);
/** Decode the selected Agent and Session reported by an App. */
export const parseAgentSessionSelection = decoder(
  agentSessionSelectionSchema,
  (value): AgentSessionSelection | null =>
    value === null ? null : frozen({ ...value }),
  "INVALID_ARGUMENT",
);
/** Decode what an App says its open conversation is doing. */
export const parseAgentActivity = decoder(
  agentActivitySchema,
  (value): AgentActivity | null =>
    value === null ? null : frozen({ ...value }),
  "INVALID_ARGUMENT",
);
/** The App names a card; only the Hub's approval authority supplies its price. */
export const parseApprovalPreview = decoder(
  Schema.NullOr(
    Schema.Struct({
      recordId: boundedText(256),
      revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    }),
  ),
  (value): Pick<ApprovalPreview, "recordId" | "revision"> | null =>
    value === null ? null : frozen({ ...value }),
  "INVALID_ARGUMENT",
);
/** Decode the App’s request for additional declared access. */
export const parsePermissionRequest = decoder(
  permissionRequestSchema,
  (value): AppPermissionRequest =>
    // Newer families appear only when named, so existing requests keep their shape.
    frozen({
      agents: frozen([...new Set(value.agents ?? [])]),
      computers: frozen([...new Set(value.computers ?? [])]),
      ...(value.git && { git: frozen([...new Set(value.git)]) }),
      ...(value.workflows && {
        workflows: frozen([...new Set(value.workflows)]),
      }),
      ...(value.events && { events: frozen([...new Set(value.events)]) }),
      ...(value.generation && {
        generation: frozen([...new Set(value.generation)]),
      }),
    }),
  "INVALID_ARGUMENT",
);
/** Decode the missing host feature an App asks the person to set up. */
export const parseSetupNeed = decoder(
  setupOpenSchema,
  (value): SetupNeed => value,
  "INVALID_ARGUMENT",
);
export const parseReady = decoder(readySchema, (value): AppReadyMessage =>
  frozen(value),
);
/** Decode a bounded theme identity published by the host. */
export const parseTheme = decoder(boundedText(512), (value) => value);
export const parseChordInvocation = decoder(
  Schema.Struct({ id: boundedText(160), repeat: Schema.Boolean }),
  (value) => frozen(value),
);
/** Decode the bounded set of host-owned keyboard shortcuts. */
export const parseReservedChords = decoder(
  Schema.Array(chordSchema).pipe(Schema.check(Schema.isMaxLength(64))),
  (parsed): readonly Readonly<ReservedChord>[] => {
    if (new Set(parsed.map((chord) => chord.id)).size !== parsed.length) {
      throw new AppError("Reserved chords are invalid", {
        code: "PROTOCOL",
        retryable: false,
      });
    }
    return frozen(parsed.map((chord) => frozen({ ...chord })));
  },
);

/** Compose a fact decoder from the maintained decoder of its domain value. */
export function parseFact<T>(
  parseValue: ReturnType<typeof Schema.decodeUnknownSync<Schema.Decoder<T>>>,
) {
  return decoder(
    Schema.Struct({ value: Schema.Unknown, version: nonNegativeInteger }),
    (parsed): Readonly<VersionedFact<T>> =>
      frozen({ value: parseValue(parsed.value), version: parsed.version }),
  );
}
export const parseContextFact = parseFact(parseContext);
/** Decode replacement live grants and context before applying their version. */
export const parseHostReconfiguration = decoder(
  Schema.Struct({
    capabilities: Schema.Array(Schema.Unknown).pipe(
      Schema.check(Schema.isMaxLength(128)),
    ),
    context: Schema.Unknown,
  }),
  (parsed): AppHostReconfigurationWire =>
    frozen({
      capabilities: frozen(
        parsed.capabilities.map((grant) => parseCapabilityGrant(grant)),
      ),
      context: parseContextFact(parsed.context),
    }),
);
const parseLifecycleFact = parseFact(parseLifecycle);
export const parseReservedChordsFact = parseFact(parseReservedChords);
export const parseThemeFact = parseFact(parseTheme);
export const parseHostLifecycleFact = flow(
  parseLifecycleFact,
  (fact): Readonly<VersionedFact<"connected" | "suspended">> => {
    if (fact.value !== "connected" && fact.value !== "suspended") {
      throw new AppError("The host lifecycle is invalid", {
        code: "PROTOCOL",
        retryable: false,
      });
    }
    return frozen({ value: fact.value, version: fact.version });
  },
);

function capabilityGrantDecoder(allowLocalTarget: boolean) {
  return decoder(
    Schema.Struct({
      handle: Schema.Unknown,
      id: boundedText(160),
      version: positiveVersion,
    }),
    (parsed): CapabilityGrantWire => {
      if (
        !(parsed.handle instanceof RpcStub) &&
        !(allowLocalTarget && parsed.handle instanceof RpcTarget)
      ) {
        throw new AppError("A capability handle is invalid", {
          code: "PROTOCOL",
          retryable: false,
        });
      }
      return frozen({
        handle: parsed.handle,
        id: parsed.id,
        version: parsed.version,
      });
    },
  );
}
/** Decode one admitted opaque capability grant without cloning its handle. */
export const parseCapabilityGrant = capabilityGrantDecoder(false);
const parseLocalCapabilityGrant = capabilityGrantDecoder(true);
function hostBootstrapDecoder(allowLocalTarget: boolean) {
  const parseGrant = allowLocalTarget
    ? parseLocalCapabilityGrant
    : parseCapabilityGrant;
  return decoder(
    Schema.Struct({
      capabilities: Schema.Array(Schema.Unknown).pipe(
        Schema.check(Schema.isMaxLength(128)),
      ),
      context: Schema.Unknown,
      identity: Schema.Unknown,
      lifecycle: Schema.Unknown,
      reservedChords: Schema.Unknown,
      theme: Schema.Unknown,
    }),
    (parsed): HostBootstrapWire =>
      frozen({
        capabilities: frozen(
          parsed.capabilities.map((grant) => parseGrant(grant)),
        ),
        context: parseContextFact(parsed.context),
        identity: parseIdentity(parsed.identity),
        lifecycle: parseHostLifecycleFact(parsed.lifecycle),
        reservedChords: parseReservedChordsFact(parsed.reservedChords),
        theme: parseThemeFact(parsed.theme),
      }),
  );
}
const parseHostBootstrap = hostBootstrapDecoder(false);
export const parseLocalHostBootstrap = hostBootstrapDecoder(true);
function rpcDecoder<T>(
  parseSuccess: ReturnType<typeof Schema.decodeUnknownSync<Schema.Decoder<T>>>,
) {
  return decoder(rpcEnvelopeSchema, (envelope): RpcResult<T> =>
    envelope.ok
      ? frozen({ ok: true, value: parseSuccess(envelope.value) })
      : frozen({ ok: false, error: fromData(envelope.error) }),
  );
}
/** Decode the bootstrap RPC envelope while retaining its admitted capability handles. */
export const parseBootstrapResult = rpcDecoder(parseHostBootstrap);
/** Decode the host’s command registration receipt or typed refusal. */
export const parseRegisteredCommandResult = rpcDecoder(
  decoder(
    Schema.Struct({ commandId: boundedText(321) }),
    (value): RegisteredCommandWire => frozen(value),
  ),
);
export const parseCommandResultRpc = rpcDecoder(
  decoder(commandResultWireSchema, (value): CommandInvocationResultWire => {
    if (value.status === "failed")
      return frozen({
        status: "failed",
        error: parseSemantic(() => parseFailure(value.error)),
      });
    const result =
      value.result === undefined ? undefined : parseJsonValue(value.result);
    return result === undefined
      ? frozen({ status: "handled" })
      : frozen({ status: "handled", result });
  }),
);
/** Decode an RPC acknowledgement or bounded typed failure. */
export const parseVoidResult = rpcDecoder(
  decoder(Schema.Undefined, () => undefined),
);
/** Decode the host’s permission decision for an App request. */
export const parsePermissionOutcomeResult = rpcDecoder(
  decoder(permissionOutcomeSchema, (value): AppPermissionOutcome => value),
);
/** Decode only the host's current-person credit notice projection. */
export const parseCreditNoticeFactsResult = rpcDecoder(
  decoder(Schema.Unknown, (value) => creditNoticeFactsSchema.parse(value)),
);
/** Decode whether the host opened the requested setup surface. */
export const parseSetupOutcomeResult = rpcDecoder(
  decoder(setupOutcomeSchema, (value): SetupOutcome => value),
);
export const parseCloseDecisionResult = rpcDecoder(
  decoder(
    Schema.Union([Schema.Boolean, Schema.Literal("guarded")]),
    (value) => value,
  ),
);
export const parseUnsavedTextResult = rpcDecoder(
  decoder(
    Schema.Array(Schema.Struct({ title: Schema.String, text: Schema.String })),
    (value): readonly AppUnsavedText[] => value,
  ),
);
export const parseBackDecisionResult = rpcDecoder(
  decoder(Schema.Boolean, (value) => value),
);

function parseSemantic<T>(parse: () => T): T {
  try {
    return parse();
  } catch (cause) {
    throw new AppError("The command metadata is invalid", {
      cause,
      code: "INVALID_ARGUMENT",
      retryable: false,
    });
  }
}

const fileSaveSchema = Schema.Struct({
  kind: Schema.Literal("saveFile"),
  name: boundedText(255).pipe(
    Schema.check(Schema.isPattern(/^[^\p{Cc}/\\]+$/u)),
  ),
  mime: boundedText(255),
  bytes: Schema.Uint8Array,
});
const fileDownloadSchema = Schema.Struct({
  kind: Schema.Literal("downloadFile"),
  path: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4096),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
  ),
});
const hostSaveSchema = Schema.Union([fileSaveSchema, fileDownloadSchema]);
const browserActionSchema = Schema.Union([
  hostSaveSchema,
  Schema.Struct({ kind: Schema.Literal("copyText"), text: Schema.String }),
]);
const activationSchema = Schema.Struct({
  type: Schema.Literal(APP_ACTIVATION_TYPE),
  request: Schema.Int,
});

/** Decode the window message that carries one save's activation evidence. */
export function parseAppActivation(
  input: unknown,
): typeof activationSchema.Type | undefined {
  const parsed = Schema.decodeUnknownResult(activationSchema)(input);
  return Result.isFailure(parsed) ? undefined : parsed.success;
}

function boundedSave(
  value: AppFileSave,
): AppFileSave | AppBrowserActionRefusal {
  if (value.name === "." || value.name === "..")
    return { kind: "refused", reason: "invalid-request" };
  if (value.bytes.byteLength > APP_BROWSER_SAVE_MAX_BYTES)
    return { kind: "refused", reason: "too-large" };
  return { ...value, bytes: new Uint8Array(value.bytes) };
}

/** The host's only browser action. Copying never crosses to the host. */
export function parseFileSave(
  input: unknown,
): AppFileSave | AppFileDownload | AppBrowserActionRefusal {
  const parsed = Schema.decodeUnknownResult(hostSaveSchema, {
    onExcessProperty: "error",
  })(input);
  return Result.isFailure(parsed)
    ? { kind: "refused", reason: "invalid-request" }
    : parsed.success.kind === "saveFile"
      ? boundedSave(parsed.success)
      : parsed.success;
}

/** Decode before effects, and reject oversized data before copying or sending it. */
export function parseBrowserAction(
  input: unknown,
): AppBrowserAction | AppBrowserActionRefusal {
  const parsed = Schema.decodeUnknownResult(browserActionSchema, {
    onExcessProperty: "error",
  })(input);
  if (Result.isFailure(parsed))
    return { kind: "refused", reason: "invalid-request" };
  const value = parsed.success;
  if (value.kind === "saveFile") return boundedSave(value);
  if (value.kind === "downloadFile") return value;
  if (
    value.text.length > APP_BROWSER_COPY_MAX_BYTES ||
    new TextEncoder().encode(value.text).byteLength > APP_BROWSER_COPY_MAX_BYTES
  )
    return { kind: "refused", reason: "too-large" };
  return value;
}

/** Decode a save, copy or explicit browser-action refusal returned by the host. */
export const parseBrowserActionOutcomeResult = rpcDecoder(
  decoder(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("saved") }),
      Schema.Struct({ kind: Schema.Literal("copied") }),
      Schema.Struct({
        kind: Schema.Literal("refused"),
        reason: Schema.Literals([
          "no-user-gesture",
          "too-large",
          "invalid-request",
          "unavailable",
          "denied",
          "busy",
        ]),
      }),
    ]),
    (value): AppBrowserActionOutcome => frozen(value),
  ),
);
