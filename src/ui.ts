import type { CreditNoticeFacts } from "./failure.js";
import type { SetupNeed, SetupOutcome } from "./lifecycle.js";
import type { NoticeActivation, NoticeInput } from "./notices.js";

/** Deliberately narrow shell affordances; domain work belongs to capabilities. */
export type HostUi = {
  /**
   * Report the open priced card; follow the credit bar's authorized balance.
   * The sentence is null while unknown, failed or unavailable. A new report,
   * null report or disconnection replaces the previous receiver.
   */
  reportApprovalPreview?(
    preview: Pick<ApprovalPreview, "recordId" | "revision"> | null,
    onCredit?: (text: string | null) => void,
  ): Promise<void>;
  /** Open the host-owned Computer picker; selection arrives through App context. */
  requestComputerChoice(): Promise<void>;
  /** Request a host browser action from a fresh user click in this App. */
  requestBrowserAction(
    input: AppBrowserAction,
  ): Promise<AppBrowserActionOutcome>;
  /**
   * Ask the trusted host for App rights. The host, never the App, renders the
   * consent and writes any grant; an empty request opens App permissions.
   */
  requestAppPermissions(
    input: AppPermissionRequest,
  ): Promise<AppPermissionOutcome>;
  /** Ask the host to open an already admitted Computer file. */
  openNavigation(input: FileNavigationInput): Promise<void>;
  /**
   * Declare this window's status bar items, such as "2 documents" or a Ports
   * button. The host renders them beside the Computer it owns; the newest
   * report wins and an empty list clears them.
   */
  reportStatus(items: readonly AppStatusItem[]): Promise<void>;
  /**
   * Say what this window's open conversation is doing, so the host can show it,
   * or null when none is open. Send it when phase or close-safety changes.
   * It carries no text. `busy` is a local automatic-close hint, not sent to
   * the host: use it when the displayed phase masks running work or input.
   * Without it, every phase except idle/done/failed keeps the window.
   * The close guard and Computer checks still apply even when `busy` is false.
   * A host that does not know the report is left alone. Optional: an App built
   * on an earlier SDK has no such method.
   */
  reportAgentActivity?(
    activity: (AgentActivity & Readonly<{ busy?: boolean }>) | null,
  ): Promise<void>;
  /**
   * Hear the person use one of this window's declared status items. One
   * owner at a time; the host never renders App UI in its chrome.
   */
  onStatusAction(handler: AppStatusActionHandler): () => void;
  /**
   * Take the person to the host's exact setup surface for what this App needs,
   * such as a model key. `unavailable` when this host has no such surface; the
   * App then keeps its own plain explanation. Context `setup` updates live once
   * the person finishes.
   */
  openSetup(need: SetupNeed): Promise<SetupOutcome>;
  /**
   * Open the host's Billing for this Team. A host that opens it over the App
   * resolves when it closes, so the App can read again.
   */
  openTeamBilling(): Promise<void>;
  /** Current person's minimal credit-notice facts. No billing history or App grant. */
  creditNoticeFacts?(): Promise<CreditNoticeFacts>;
  /** Suggest this App's desktop Gills while focused with browser activation.
   * The host shows a notice; the member must choose Review to open Settings.
   * The App receives no layout or placement authority. */
  openDesktopSettings(): Promise<void>;
  /** Tell the host which Agent conversation this App currently has
   * selected, or null when none is selected. */
  reportAgentSessionSelection(
    selection: AgentSessionSelection | null,
  ): Promise<void>;
  /**
   * Tell the person something while the App stays usable: a failed action, a
   * finished job, work in flight. The host owns the toast and the notification
   * menu and stamps your App's name on it. The same `key` updates in place;
   * actions need a key and answer through {@link HostUi.onNoticeAction}.
   * Hosts draw a notice's actions and honor `clearNotice` for the App's own
   * toasts first; for `reach: "desktop"` they are draw-only until hosts wire
   * desktop actions and clearing (lane N2).
   */
  notify(notice: NoticeInput): Promise<void>;
  /** Resolve the notice under this key, such as a refresh that now succeeded. */
  clearNotice(key: string): Promise<void>;
  /**
   * Hear the person use an action on one of this App's notices. One owner at a
   * time; only an action the App declared on a live key reaches it.
   */
  onNoticeAction(handler: AppNoticeActionHandler): () => void;
};

/** A ledger quote shown by one open card, never permission to spend. */
export type ApprovalPreview = Readonly<{
  /** The ledger record whose card is open. */
  recordId: string;
  /** The revision actually shown, not a later pending request. */
  revision: number;
  /** When the card's quote stops being usable, in epoch milliseconds. */
  expiresAt: number;
  /** The same enforced ceiling the card received from the ledger. */
  priceMilliunits: number;
}>;

/** The most readouts one App window's status bar shows. */
export const APP_STATUS_ITEMS_MAX = 6;
/** The longest readout a window's status bar shows. */
export const APP_STATUS_TEXT_MAX = 80;

/** The most choices one status menu offers. */
export const APP_STATUS_OPTIONS_MAX = 16;

/** Items that may drop first when the window is too narrow for all of them. */
export type AppStatusPriority = "low";

/** The marks a host can draw before a status button's label. */
export type AppStatusIcon = "folder" | "ports" | "processes" | "access";

/** A readout's live state, shown as a small light before its text. */
export type AppStatusTone = "neutral" | "success" | "warning" | "error";

/** One choice in a status menu, such as a folder or a port. */
export type AppStatusOption = Readonly<{
  id: string;
  text: string;
  /** Marks the current choice in a picker-style menu. */
  checked?: boolean;
  disabled?: boolean;
}>;

/**
 * One item an App declares for its window's status bar, as data: a readout,
 * a button, a toggle, or a menu of choices. Using one delivers an
 * {@link AppStatusAction} back to the App.
 */
export type AppStatusItem =
  | Readonly<{
      id: string;
      text: string;
      /** Hold this item at the bar's far end, like a save state. */
      end?: boolean;
      /** `low` items drop first when the bar runs out of room. */
      priority?: AppStatusPriority;
      kind: "text";
      tone?: AppStatusTone;
    }>
  | Readonly<{
      id: string;
      text: string;
      /** Hold this item at the bar's far end, like a save state. */
      end?: boolean;
      /** `low` items drop first when the bar runs out of room. */
      priority?: AppStatusPriority;
      kind: "button";
      /** A host-drawn mark before the label. */
      icon?: AppStatusIcon;
      /** A positive count after the label; zero is hidden. */
      count?: number;
      /** A small status light before the label; omitted draws none. */
      tone?: AppStatusTone;
      /** Work is under way: the light pulses (neutral tone when none is set). */
      busy?: boolean;
      /** A longer description, such as a full folder path. */
      title?: string;
      disabled?: boolean;
      /** The button opens App UI: a tray or a dialog. */
      opens?: "dialog";
      /** Whether the UI this button opens is open now. */
      expanded?: boolean;
    }>
  | Readonly<{
      id: string;
      text: string;
      /** Hold this item at the bar's far end, like a save state. */
      end?: boolean;
      /** `low` items drop first when the bar runs out of room. */
      priority?: AppStatusPriority;
      kind: "toggle";
      pressed: boolean;
    }>
  | Readonly<{
      id: string;
      text: string;
      end?: boolean;
      priority?: AppStatusPriority;
      kind: "picker";
      plural: string;
      value: string | null;
      placeholder: string;
      disabled?: boolean;
      options: readonly Readonly<{ id: string; text: string }>[];
    }>
  | Readonly<{
      id: string;
      text: string;
      /** Hold this item at the bar's far end, like a save state. */
      end?: boolean;
      /** `low` items drop first when the bar runs out of room. */
      priority?: AppStatusPriority;
      kind: "menu";
      count?: number;
      title?: string;
      options: readonly AppStatusOption[];
    }>;

/**
 * The person used a status item; `optionId` names a chosen menu option.
 * `anchor` is where the item sits along the App's surface, in CSS pixels from
 * its inline start, so App UI it opens can sit above it.
 */
export type AppStatusAction = Readonly<{
  itemId: string;
  optionId?: string;
  anchor?: Readonly<{ start: number; width: number }>;
}>;

/** Handles one status action; `true` when the App acted on it. */
export type AppStatusActionHandler = (
  action: AppStatusAction,
) => boolean | Promise<boolean>;

/** Exact Agent conversation selected by an App for the authenticated shell. */
export type AgentSessionSelection = Readonly<{
  agentId: string;
  sessionId: string;
}>;
/** What an Agent conversation is doing right now, as the person sees it. */
export type AgentActivityPhase =
  | "idle"
  | "typing"
  | "sending"
  | "queued"
  | "thinking"
  | "compacting"
  | "tool"
  | "responding"
  | "waiting"
  | "retrying"
  | "done"
  | "failed";

/** One App window's open conversation and its phase. */
export type AgentActivity = Readonly<{
  agentId: string;
  sessionId: string;
  phase: AgentActivityPhase;
  /** False while the App opened this chat by itself and it is untouched. */
  chosen: boolean;
}>;
/** A presentation-neutral request to open an already admitted Computer file. */
export type FileNavigationInput = {
  readonly computerId: string;
  readonly path: string;
};

/** Receives the person's use of a notice action; returns nothing. */
export type AppNoticeActionHandler = (action: NoticeActivation) => void;

/** Agent rights an App may ask its host to grant through consent. */
export type AgentAccessOperation =
  "agent.list" | "agent.manage" | "agent.read" | "agent.send";

/** Computer rights an App may ask its host to grant through consent. */
export type ComputerAccessOperation =
  | "computer.list"
  | "computer.readFile"
  | "computer.writeFile"
  | "computer.execute"
  | "computer.create";

/** Git rights an App may ask its host to grant through consent. */
export type GitAccessOperation = "git.repository";

/** Workflow rights an App may ask its host to grant through consent. */
export type WorkflowAccessOperation =
  "workflow.publish" | "workflow.arm" | "workflow.run";

/** Event rights an App may ask its host to grant through consent. */
export type EventAccessOperation = "app.events.emit";

/** Generation rights an App may ask its host to grant through consent. */
export type GenerationAccessOperation =
  "llm.generation" | "media.generation" | "media.share";

/** The rights an App asks for; the host bounds them by its declared ceiling. */
export type AppPermissionRequest = Readonly<{
  agents?: readonly AgentAccessOperation[];
  computers?: readonly ComputerAccessOperation[];
  git?: readonly GitAccessOperation[];
  workflows?: readonly WorkflowAccessOperation[];
  events?: readonly EventAccessOperation[];
  generation?: readonly GenerationAccessOperation[];
}>;

/** Every right an App can ask for, by the grant catalog's own name. */
export type AppRight =
  | AgentAccessOperation
  | ComputerAccessOperation
  | GitAccessOperation
  | WorkflowAccessOperation
  | EventAccessOperation
  | GenerationAccessOperation;

/** Every `AppRight`, for hosts that read grants by catalog name. */
export const APP_RIGHTS: readonly AppRight[] = [
  "agent.list",
  "agent.manage",
  "agent.read",
  "agent.send",
  "computer.list",
  "computer.readFile",
  "computer.writeFile",
  "computer.execute",
  "computer.create",
  "git.repository",
  "workflow.publish",
  "workflow.arm",
  "workflow.run",
  "app.events.emit",
  "llm.generation",
  "media.generation",
  "media.share",
];

/**
 * Whether this App holds one right now. `granted`: the owner's grant covers it.
 * `missing`: it is declared but not covered, so a request would ask the person.
 */
export type AppRightState = "granted" | "missing";

/** The App's own grants, by right. A right the App does not declare is absent. */
export type AppPermissions = Readonly<Partial<Record<AppRight, AppRightState>>>;

/**
 * `granted`: the host saved a grant covering the request. `declined`: the user
 * said not now. `customize`: the host opened its full permission settings.
 */
export type AppPermissionOutcome = "granted" | "declined" | "customize";

/** Maximum file size sent through the user-initiated host browser door. */
export const APP_BROWSER_SAVE_MAX_BYTES = 32 * 1024 * 1024;
/** Maximum UTF-8 text size an App copies in one action. */
export const APP_BROWSER_COPY_MAX_BYTES = 1024 * 1024;

/** A file the host saves for the App, whose frame may not download by itself. */
export type AppFileSave = Readonly<{
  kind: "saveFile";
  name: string;
  mime: string;
  bytes: Uint8Array;
}>;

/** Download one file on the selected Computer, using the browser's native stream. */
export type AppFileDownload = Readonly<{
  kind: "downloadFile";
  path: string;
}>;

/**
 * A browser effect an App starts from a click or key press. The App's own frame
 * writes the clipboard, so the browser itself checks the press; the host saves
 * files and decides whether the press was the App's.
 */
export type AppBrowserAction =
  AppFileSave | AppFileDownload | Readonly<{ kind: "copyText"; text: string }>;

/** A browser action can be refused without disconnecting the App. */
export type AppBrowserActionRefusal = Readonly<{
  kind: "refused";
  reason:
    | "no-user-gesture"
    | "too-large"
    | "invalid-request"
    | "unavailable"
    | "denied"
    | "busy";
}>;

/** Saved means a browser download was initiated, not a confirmed disk write. */
export type AppBrowserActionOutcome =
  | Readonly<{ kind: "saved" }>
  | Readonly<{ kind: "copied" }>
  | AppBrowserActionRefusal;
