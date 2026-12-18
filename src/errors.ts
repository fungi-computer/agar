import * as Schema from "effect/Schema";
import {
  appDeliveryRefusedMessage,
  appDeliveryRefusedSchema,
  unfundedAppDeliveryRefusedMessage,
} from "./internal/delivery-pending.js";
import * as Option from "effect/Option";
import * as z from "zod";
import { setupNeedSchema } from "./internal/setup-need.js";
import { unsyncedMessage } from "./computer-contracts.js";
import {
  appBackendRefusalSchema,
  appFailureReasons,
  appApprovalRequiredSchema,
  type AppApprovalRequired,
  appGitStorageUsageSchema,
  type AppGitStorageUsage,
  type AppFailureReason,
  type AppFailureWhere,
} from "./backend-refusal.js";
import {
  mediaProviderDetailMax,
  mediaProviderDiagnosticSchema,
  mediaProviderDiagnosticZodSchema,
  mediaProviderErrorCategorySchema,
} from "./internal/media-diagnostic.js";

export {
  appGitStorageUsageSchema,
  type AppGitStorageUsage,
} from "./backend-refusal.js";
export { mediaProviderDetailMax };
export type { AppApprovalRequired } from "./backend-refusal.js";

/** Why a provider call failed, in the closed set Prints can explain. */
export type MediaProviderReason =
  | "credits_exhausted"
  | "content_refused"
  | "invalid_input"
  | "rate_limited"
  | "provider_unavailable"
  | "remote_binding_disabled"
  | "timeout"
  | "spending_limit";

/** Declaration-safe projection of the canonical Media diagnostic grammar. */
export type MediaProviderDiagnostic =
  | Readonly<{
      /** Allowlisted Workers AI category; never a provider message. */
      category:
        | "InferenceUpstreamError"
        | "AiInternalError"
        | "TypeError"
        | "AbortError"
        | "TimeoutError"
        | "Error";
      /** Four- or five-digit provider prefix, or null when absent. */
      code: number | null;
      /** Host-classified failure class, independent of public error prose. */
      reason?: MediaProviderReason;
      /** The provider's short, host-sanitized sentence; never keys or JSON. */
      detail?: string;
    }>
  | Readonly<{
      /** A completed video result could not be downloaded. */
      category: "result_download";
      /** Native Response status, including zero. */
      status: number;
    }>
  | Readonly<{
      /** The host's own media service failed, such as a celld Hub's edge port. */
      category: "media_service";
      /** The service's closed failure, never its message. */
      failure: MediaServiceFailure;
    }>;

/** Why the host's own media service failed, in the closed set Prints can explain. */
export type MediaServiceFailure =
  | "invalid_request"
  | "unauthorized"
  | "unavailable"
  | "rate_limited"
  | "too_large"
  | "unreachable"
  | "invalid_response"
  | "interrupted"
  | "not_saved";

/** Decode only safe provider facts, rejecting unmodeled private fields. */
export function decodeMediaProviderDiagnostic(
  input: unknown,
): MediaProviderDiagnostic {
  // Bidirectional projection check, erased from the Promise declaration graph.
  return Schema.decodeUnknownSync(mediaProviderDiagnosticSchema, {
    onExcessProperty: "error",
  })(input) satisfies [MediaProviderDiagnostic] extends [
    typeof mediaProviderDiagnosticSchema.Type,
  ]
    ? MediaProviderDiagnostic
    : never;
}

/**
 * Documentable wire projection of the canonical diagnostic grammar.
 * Its owner supplies the native Zod dialect so output declarations remain
 * documentable without transforms, coercions or an unchecked type assertion.
 */
export const mediaProviderDiagnosticWireSchema: z.ZodType<MediaProviderDiagnostic> =
  mediaProviderDiagnosticZodSchema;

/** Decode an ordinary Error name without retaining arbitrary upstream text. */
export function decodeMediaProviderErrorCategory(
  input: string | undefined,
): Exclude<
  MediaProviderDiagnostic["category"],
  "result_download" | "media_service"
> {
  return (
    Option.getOrUndefined(
      Schema.decodeUnknownOption(mediaProviderErrorCategorySchema)(input),
    ) ?? "Error"
  );
}

/** The closed set of reasons an AppError can state; every SDK and
 * host-reported failure is tagged with exactly one of these codes. */
export const appErrorCodes = [
  "APP_CONFIGURATION_FAILED",
  "CANCELLED",
  "CAPABILITY_DENIED",
  "CAPABILITY_REVOKED",
  "COMMAND_NOT_DECLARED",
  "CONFLICT",
  "DAILY_LIMIT_REACHED",
  "DELIVERY_PENDING",
  "DELIVERY_REFUSED",
  "DESKTOP_OBSERVATION_LIMIT_REACHED",
  "DISCONNECTED",
  "FILE_EXISTS",
  "FILE_NOT_FOUND",
  "FILE_READ_ONLY",
  "FILE_TOO_LARGE",
  "HOST_FAILURE",
  "HOST_UNSUPPORTED",
  "IDENTITY",
  "INSUFFICIENT_CREDIT",
  "INVALID_ARGUMENT",
  /** A provider tried and failed. Never use it for a missing provider, account
   * or binding: that is `SETUP_REQUIRED`, which names what to set up. */
  "MEDIA_PROVIDER_FAILURE",
  "MEDIA_PROVIDER_FAILURE_UNCHARGED",
  "PROTOCOL",
  "SAFETY_FILTER_REFUSED",
  "SELECTION_CHANGED",
  /** Something the App needs is not set up; carries `need` for the copy. */
  "SETUP_REQUIRED",
  "TIMEOUT",
  "BILLING_ACCESS_DENIED",
  "COMPUTER_BUSY",
  "COMPUTER_UNRESPONSIVE",
  "COMPUTER_SAVE_FAILED",
  "COMPUTER_STOP_FAILED",
  "COMPUTER_STORAGE_FULL",
  /** A machine attached to the Computer could not be checked for newer changes. */
  "COMPUTER_MACHINE_UNREACHABLE",
  "COMPUTER_REFUSED",
  "PROCESS_REQUEST_ID_REQUIRED",
] as const;
/** One closed App error code from `appErrorCodes`. */
export type AppErrorCode = (typeof appErrorCodes)[number];

/** One pending-delivery refusal shared by admission and the shell. */
export type AppDeliveryPending = Readonly<{
  code: Extract<AppErrorCode, "DELIVERY_PENDING">;
}>;

/** The reason carried only by a delivery refusal, owned by its wire schema. */
export type AppDeliveryRefusalReason =
  (typeof appDeliveryRefusedSchema)["Type"]["reason"];

const describedAppErrorSchema = /* @__PURE__ */ Schema.Struct({
  name: /* @__PURE__ */ Schema.Literal("AppError"),
  code: /* @__PURE__ */ Schema.Literals(appErrorCodes),
  retryable: Schema.Boolean,
  need: /* @__PURE__ */ Schema.optional(Schema.String),
  // Decoded leniently below: a newer host's reason must not fail the description.
  reason: /* @__PURE__ */ Schema.optional(Schema.String),
  ref: /* @__PURE__ */ Schema.optional(Schema.String),
  where: /* @__PURE__ */ Schema.optional(Schema.Unknown),
  approval: /* @__PURE__ */ Schema.optional(Schema.Unknown),
  gitStorage: /* @__PURE__ */ Schema.optional(Schema.Unknown),
});

const appFailureReasonSchema =
  /* @__PURE__ */ Schema.Literals(appFailureReasons);
const failureWhereSchema = /* @__PURE__ */ Schema.Struct({
  binding: Schema.String,
  method: Schema.String,
  path: Schema.String,
});

/** Required construction options for an AppError. */
export type AppErrorOptions = {
  readonly cause?: unknown;
  readonly code: AppErrorCode;
  /** Every error states retry truth explicitly; absence is not a verdict. */
  readonly retryable: boolean;
  /** What a `SETUP_REQUIRED` failure needs, in plain words such as "a model". */
  readonly need?: string;
  /** The host's stated cause; `describeAppError` words it in place of the code's copy. */
  readonly reason?: AppFailureReason | AppDeliveryRefusalReason;
  /** Names this failure in the host's logs, shown with causes that are our bug. */
  readonly ref?: string;
  /**
   * One plain sentence a Computer host stated for its own failure, such as a
   * boot failure. Only Computer chrome words it (`describeComputerRefusal`);
   * generic App error copy never shows it.
   */
  readonly detail?: string;
  /** For `binding_reply_invalid`: which connection, method and field. */
  readonly where?: AppFailureWhere;
  /** The App and capability requiring owner approval. */
  readonly approval?: AppApprovalRequired;
  readonly gitStorage?: AppGitStorageUsage;
};

const freeStorageFullMessage =
  "This App is out of free storage. Add credit to keep saving.";

/** The SDK's one typed failure. Carries a closed `code` naming the failure
 * kind and an explicit `retryable` verdict, instead of leaving callers to
 * guess either from the message or exception shape. */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  /** Set only on `SETUP_REQUIRED`: the missing thing, for the copy. */
  readonly need: string | undefined;
  /** The host's stated cause, when it supplied one. */
  readonly reason: AppFailureReason | AppDeliveryRefusalReason | undefined;
  /** The log reference for this failure, when the host supplied one. */
  readonly ref: string | undefined;
  /** The host's own plain sentence for this failure, when it stated one. */
  readonly detail: string | undefined;
  /** Which connection's reply was unreadable, when the host said. */
  readonly where: AppFailureWhere | undefined;
  readonly approval: AppApprovalRequired | undefined;
  readonly gitStorage: AppGitStorageUsage | undefined;

  constructor(message: string, options: AppErrorOptions) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = options.code;
    this.retryable = options.retryable;
    this.need = options.need;
    this.reason = options.reason;
    this.ref = options.ref;
    this.detail = options.detail;
    this.where = options.where;
    this.approval = options.approval;
    this.gitStorage = options.gitStorage;
  }
}

/** Host-owned storage refusal; the original quota/provider failure stays in cause. */
export class AppStorageFullError extends AppError {
  constructor(cause: unknown) {
    super(freeStorageFullMessage, {
      code: "INSUFFICIENT_CREDIT",
      reason: "free_storage_full",
      retryable: false,
      cause,
    });
  }
}

/** Approved Git quota copy, shared by native errors and the Add credit toast. */
export function appGitStorageFullMessage(usage: AppGitStorageUsage): string {
  return `This App's total pushed Git data limit is ${String(usage.limitBytes)} bytes (${String(usage.limitBytes / (1024 * 1024))} MiB). It currently uses ${String(usage.usedBytes)} bytes of total pushed data; this push needs ${String(usage.writeBytes)} more bytes. Add credit to keep saving.`;
}

/** Git ingress refused before mutation; the reservation's measurements remain its cause. */
export class AppGitStorageFullError extends AppError {
  declare readonly gitStorage: AppGitStorageUsage;
  constructor(usage: AppGitStorageUsage) {
    const parsed = appGitStorageUsageSchema.parse(usage);
    super(appGitStorageFullMessage(parsed), {
      code: "INSUFFICIENT_CREDIT",
      reason: "free_storage_full",
      retryable: false,
      gitStorage: parsed,
      cause: { store: "git", ...parsed },
    });
  }
}

/** Trusted presentation copy; overrides never change recovery or retry policy. */
export type ErrorCopy = Readonly<{
  title: string;
  message: string;
}>;

/** Recovery hints are for the caller's UI, never an instruction to retry automatically. */
export type ErrorDescription = ErrorCopy &
  Readonly<{
    retryable: boolean;
    action?: "grant" | "retry" | "reconnect" | "billing" | "setup";
  }>;

type CopyEntry = ErrorCopy & Pick<ErrorDescription, "action">;

/** An out-of-contract `need` is ignored rather than failing the whole description. */
function setupNeed(value: string | undefined): string | undefined {
  return Option.getOrUndefined(
    Schema.decodeUnknownOption(setupNeedSchema)(value),
  );
}

function setupMessage(need: string | undefined): string {
  return `This needs ${need ?? "setup"} first.`;
}

// User-facing wording approved by Levi; keep it in one reviewable table.
const errorCopy = {
  APP_CONFIGURATION_FAILED: {
    title: "Couldn't load the App",
    message:
      "The App's configuration could not be loaded. Try opening it again.",
  },
  CANCELLED: {
    title: "Request cancelled",
    message:
      "It stopped before it finished. Start it again if you still want it.",
  },
  COMPUTER_BUSY: {
    title: "Computer is busy",
    message: "The Computer is busy. Check it before trying Stop again.",
  },
  COMPUTER_UNRESPONSIVE: {
    title: "Computer not answering",
    message:
      "The Computer stopped responding. Try again or ask its owner to restart it. Restarting loses unsaved files.",
  },
  COMPUTER_SAVE_FAILED: {
    title: "Computer files not saved",
    message:
      "The Computer's files could not be saved. It is still running; saving will retry, then it stops.",
  },
  COMPUTER_STOP_FAILED: {
    title: "Computer not stopped",
    message: "The Computer's runtime could not be stopped. Try Stop again.",
  },
  COMPUTER_MACHINE_UNREACHABLE: {
    title: "Machine offline",
    message: unsyncedMessage,
  },
  COMPUTER_STORAGE_FULL: {
    title: "Computer storage full",
    message:
      "The Computer's storage is full. Delete files you don't need, then try again.",
  },
  PROCESS_REQUEST_ID_REQUIRED: {
    title: "Process start refused",
    message:
      "The process was not started because its request ID is missing. Reopen the App and try again.",
  },
  COMPUTER_REFUSED: {
    title: "Computer refused the request",
    message: "The Computer refused this request. Check it, then try again.",
  },
  BILLING_ACCESS_DENIED: {
    title: "Billing access needed",
    message: "You don't have permission to read this Computer's billing.",
  },
  CAPABILITY_DENIED: {
    title: "Access needed",
    message: "This App needs permission to do that.",
    action: "grant",
  },
  CAPABILITY_REVOKED: {
    title: "Access changed",
    message: "This App no longer has permission to do that.",
    action: "grant",
  },
  COMMAND_NOT_DECLARED: {
    title: "Action unavailable",
    message: "This App doesn't include that action. It may need an update.",
  },
  CONFLICT: {
    title: "File changed",
    message: "This file changed elsewhere. Review it before saving again.",
  },
  DAILY_LIMIT_REACHED: {
    title: "Daily limit reached",
    message:
      "Today's spending limit for this Oyster is used up. It resets at 00:00 UTC.",
  },
  DELIVERY_PENDING: {
    title: "App delivery pending",
    message: "The App hasn't finished getting ready. Try opening it again.",
  },
  DELIVERY_REFUSED: {
    title: "App delivery refused",
    message: appDeliveryRefusedMessage,
  },
  DESKTOP_OBSERVATION_LIMIT_REACHED: {
    title: "Desktop observation limit reached",
    message:
      "This desktop already has 24 active observations. Close one before adding another.",
  },
  DISCONNECTED: {
    title: "Connection lost",
    message: "Reopen the App to connect again.",
    action: "reconnect",
  },
  HOST_FAILURE: {
    title: "Couldn't complete the request",
    message:
      "The host stopped answering. Reopen the App or reload the workspace.",
  },
  HOST_UNSUPPORTED: {
    title: "Not available here",
    message: "This host doesn't offer that.",
  },
  FILE_EXISTS: {
    title: "File already exists",
    message: "Something with that name is already there. Choose another name.",
  },
  FILE_NOT_FOUND: {
    title: "File not found",
    message: "That file or folder is no longer on the Computer.",
  },
  FILE_READ_ONLY: {
    title: "Read-only folder",
    message: "That folder is read-only. Choose another folder.",
  },
  FILE_TOO_LARGE: {
    title: "File too large",
    message: "Choose a file within the supported size limit.",
  },
  IDENTITY: {
    title: "Couldn't connect",
    message: "Reopen the App to connect again.",
    action: "reconnect",
  },
  INSUFFICIENT_CREDIT: {
    title: "Out of credit",
    message:
      "Your Team doesn't have enough credit for this. Add credit to continue.",
    action: "billing",
  },
  INVALID_ARGUMENT: {
    title: "Request not accepted",
    message: "Some of the details weren't usable. Check them and try again.",
  },
  MEDIA_PROVIDER_FAILURE: {
    title: "Generation failed",
    message:
      "The model couldn't complete this generation. Change the prompt or model and send again.",
  },
  MEDIA_PROVIDER_FAILURE_UNCHARGED: {
    title: "Generation failed",
    message:
      "The model couldn't complete this generation. You weren't charged. Change the prompt or model and send again.",
  },
  PROTOCOL: {
    title: "Couldn't read the response",
    message:
      "The host sent something this App doesn't understand. Reload the workspace; if it keeps happening, the App may need an update.",
  },
  SAFETY_FILTER_REFUSED: {
    title: "Generation refused",
    message:
      "The model refused this generation. Change the prompt or reference image and send again.",
  },
  SELECTION_CHANGED: {
    title: "Selection changed",
    message:
      "The selection changed during this request. Reopen the App to continue.",
    action: "reconnect",
  },
  SETUP_REQUIRED: {
    title: "Setup needed",
    message: /* @__PURE__ */ setupMessage(undefined),
    action: "setup",
  },
  TIMEOUT: {
    title: "Still waiting",
    message: "The request didn't respond in time. Its outcome isn't known yet.",
  },
  UNKNOWN: {
    title: "Something went wrong",
    message: "The App couldn't complete this request.",
  },
} satisfies Readonly<Record<AppErrorCode | "UNKNOWN", CopyEntry>>;

/** " (ref abc)" for causes that are ours, so a report maps to a log line. */
function refSuffix(ref: string | undefined): string {
  return ref === undefined || ref === "" ? "" : ` (ref ${ref})`;
}

// What the host said went wrong, in plain words. Each entry names the cause;
// none carries exception text. Reviewed in this table with `errorCopy`.
const reasonCopy = {
  unavailable: () => ({
    title: "App access unavailable",
    message:
      "The Team could not check this App’s access. Try again in a moment.",
  }),
  command_access: () => ({
    title: "Computer access unavailable",
    message:
      "Computer command access could not be checked. Try again in a moment.",
  }),
  authority_error: () => ({
    title: "Computer permission unavailable",
    message:
      "Computer permission could not be prepared. Try again in a moment.",
  }),
  exec_isolation_required: () => ({
    title: "App can't run here",
    message: "This App needs a runtime this host doesn't have.",
  }),
  execution_not_admitted: () => ({
    title: "App not allowed to run",
    message:
      "This App isn't allowed to run right now. A Team owner can check its access.",
  }),
  artifact_unavailable: () => ({
    title: "App files missing",
    message: "This App's files couldn't be loaded. Update or reinstall it.",
  }),
  disabled: () => ({
    title: "App turned off",
    message: "This App is turned off.",
  }),
  timed_out: () => ({
    title: "Still waiting",
    message:
      "The App took too long to answer. Its result isn't known; check before you retry.",
  }),
  approval_required: (_ref, _where, approval) => ({
    title: "App approval needed",
    message:
      approval === undefined
        ? "This App needs your approval. Open App permissions to review it."
        : `${approval.appName} needs your approval for ${approval.capability}. Open App permissions to review it.`,
    action: "grant",
  }),
  permission_changed: () => ({
    title: "Access changed",
    message:
      "This App's access changed while it was working. Review its permissions.",
    action: "grant",
  }),
  binding_reply_invalid: (ref, where) => ({
    title: "Internal error",
    message:
      where === undefined
        ? `One of the App's connections returned an answer we couldn't read. That's our bug${refSuffix(ref)}.`
        : `The App's ${where.binding.toLowerCase()} connection answered ${where.method} with something we couldn't read${where.path === "" ? "" : ` (${where.path})`}. That's our bug${refSuffix(ref)}.`,
  }),
  cancelled: () => ({
    title: "Request cancelled",
    message:
      "This request was cancelled before it finished. Start it again if you still want it.",
  }),
  request_too_large: () => ({
    title: "Request too large",
    message:
      "This request is too large for the App to accept. Try something smaller.",
  }),
  restoring: () => ({
    title: "Restoring from storage",
    message:
      "This Team's Apps are being restored from storage. Try again in a minute.",
  }),
  starting: () => ({
    title: "Starting",
    message: "Your Apps are starting. Try again in a moment.",
  }),
  capacity: () => ({
    title: "Fungi is busy",
    message: appDeliveryRefusedMessage,
  }),
  permissions_updating: () => ({
    title: "Permissions updating",
    message:
      "This Team's permissions are being updated. Try again in a minute.",
  }),
  not_offered: (_ref, where) => ({
    title: "Operation unavailable",
    message:
      where === undefined
        ? "This App doesn't offer that."
        : `This host doesn't offer ${where.binding}.${where.method}.`,
  }),
  free_storage_full: () => ({
    title: "App storage is full",
    message: freeStorageFullMessage,
    action: "billing",
  }),
  backend_error: (ref) => ({
    title: "The App failed",
    message: `The App's own code failed on this request${refSuffix(ref)}.`,
  }),
  internal: (ref) => ({
    title: "Internal error",
    message: `An internal error stopped the App from running this request${refSuffix(ref)}.`,
  }),
} satisfies Readonly<
  Record<
    AppFailureReason,
    (
      ref: string | undefined,
      where: AppFailureWhere | undefined,
      approval: AppApprovalRequired | undefined,
    ) => CopyEntry
  >
>;

/**
 * Describe an SDK-decoded failure without exposing exception or request data.
 * The error owner retains retry truth. Grant and reconnect hints describe
 * prerequisites, so they can accompany a non-retryable operation.
 */
export function describeAppError(
  cause: unknown,
  overrides?: Partial<Record<AppErrorCode, ErrorCopy>>,
): ErrorDescription {
  // The picked shell and host can be separate bundles of this same SDK.
  const decoded = Schema.decodeUnknownOption(describedAppErrorSchema)(cause);
  if (Option.isNone(decoded)) return { ...errorCopy.UNKNOWN, retryable: false };
  const error = decoded.value;
  const entry: CopyEntry = errorCopy[error.code];
  if (error.code === "DELIVERY_REFUSED") {
    const delivery = Schema.decodeUnknownOption(appDeliveryRefusedSchema)(
      error,
    );
    if (
      Option.isSome(delivery) &&
      delivery.value.reason === "unfunded_capacity_full"
    )
      return {
        title: "App slots are in use",
        message: unfundedAppDeliveryRefusedMessage,
        action: "billing",
        retryable: error.retryable,
      };
  }

  const reason = Option.getOrUndefined(
    Schema.decodeUnknownOption(appFailureReasonSchema)(error.reason),
  );
  if (reason === "free_storage_full") {
    const usage = appGitStorageUsageSchema.safeParse(error.gitStorage);
    if (usage.success)
      return {
        title: "App Git storage is full",
        message: appGitStorageFullMessage(usage.data),
        action: "billing",
        retryable: false,
      };
  }
  if (reason !== undefined) {
    const where = Option.getOrUndefined(
      Schema.decodeUnknownOption(failureWhereSchema)(error.where),
    );
    const approval = appApprovalRequiredSchema.safeParse(error.approval);
    const stated: CopyEntry = reasonCopy[reason](
      error.ref,
      where,
      approval.success ? approval.data : undefined,
    );
    const statedAction =
      stated.action ?? (error.retryable ? "retry" : undefined);
    const description = {
      title: stated.title,
      message: stated.message,
      retryable: error.retryable,
    };
    return statedAction
      ? { ...description, action: statedAction }
      : description;
  }
  const copy =
    overrides?.[error.code] ??
    (error.code === "SETUP_REQUIRED"
      ? { title: entry.title, message: setupMessage(setupNeed(error.need)) }
      : entry);
  const action = entry.action ?? (error.retryable ? "retry" : undefined);
  const description = {
    title: copy.title,
    message: copy.message,
    retryable: error.retryable,
  };
  if (action) return { ...description, action };
  return description;
}

const failureTextMax = 200;

/** A request that never reached its server (a dropped connection or DNS failure). */
export class NetworkRequestError extends Error {
  constructor(options?: ErrorOptions) {
    super("The network request failed. Check your connection.", options);
    this.name = "NetworkRequestError";
  }
}

/**
 * One phrase naming why a failed call failed, for a toast, without a final
 * period so a caller can punctuate once. An App error states its cause through
 * {@link describeAppError}; a {@link NetworkRequestError} says the connection
 * failed; any other thrown Error states its own message (our own code wrote
 * it), capped; anything else says no reason was given. Never the generic
 * "something went wrong".
 */
export function failureCause(cause: unknown): string {
  const decoded = Schema.decodeUnknownOption(describedAppErrorSchema)(cause);
  const stated = Option.isSome(decoded)
    ? describeAppError(cause).message
    : cause instanceof z.ZodError
      ? "The response was not in the expected shape"
      : cause instanceof Error
        ? cause.message.trim()
        : "";
  const phrase = stated.replace(/\.+$/u, "");
  if (phrase.length === 0) return "No reason was given";
  return phrase.length > failureTextMax
    ? `${phrase.slice(0, failureTextMax)}…`
    : phrase;
}

/** What failed, then why, as one sentence: "The conversation could not be started: <cause>." */
export function failureMessage(what: string, cause: unknown): string {
  return `${what}: ${failureCause(cause)}.`;
}

/**
 * {@link failureMessage} for an App whose host may put private text in an
 * untyped error. A typed App error states its cause; anything else says only
 * that the host returned an error it did not describe.
 */
export function typedFailureMessage(what: string, cause: unknown): string {
  return `${what}: ${typedFailureCause(cause)}.`;
}

/**
 * Why a call failed, for an App whose host may put private text in an untyped
 * error: a typed App error states its cause, anything else says only that the
 * host returned an error it did not describe. No trailing period.
 */
export function typedFailureCause(cause: unknown): string {
  return Option.isSome(
    Schema.decodeUnknownOption(describedAppErrorSchema)(cause),
  )
    ? failureCause(cause)
    : "the host returned an error it did not describe";
}

/** The closed code each stated reason travels under; the reason words the copy. */
const reasonCode = {
  unavailable: "HOST_FAILURE",
  command_access: "HOST_FAILURE",
  authority_error: "HOST_FAILURE",
  exec_isolation_required: "HOST_FAILURE",
  execution_not_admitted: "HOST_FAILURE",
  artifact_unavailable: "HOST_FAILURE",
  disabled: "HOST_FAILURE",
  timed_out: "TIMEOUT",
  permission_changed: "CAPABILITY_REVOKED",
  approval_required: "CAPABILITY_DENIED",
  binding_reply_invalid: "HOST_FAILURE",
  backend_error: "HOST_FAILURE",
  free_storage_full: "INSUFFICIENT_CREDIT",
  cancelled: "CANCELLED",
  request_too_large: "HOST_FAILURE",
  restoring: "HOST_FAILURE",
  capacity: "HOST_FAILURE",
  starting: "HOST_FAILURE",
  permissions_updating: "HOST_FAILURE",
  not_offered: "HOST_UNSUPPORTED",
  internal: "HOST_FAILURE",
} as const satisfies Readonly<Record<AppFailureReason, AppErrorCode>>;

/**
 * The failure a non-ok App backend response states. A host body naming a closed
 * reason (and its log ref) becomes an `AppError` carrying both, so
 * `describeAppError` words the real cause; a body that names none still says
 * which status the backend answered. The one place a response turns into an
 * App failure: callers do not word it themselves.
 */
export async function readAppFailure(response: Response): Promise<AppError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    // A body that is not JSON states no reason.
    if (!(cause instanceof SyntaxError)) throw cause;
  }
  const retryable = response.status >= 500;
  const stated = appBackendRefusalSchema.safeParse(body);
  if (!stated.success)
    return new AppError(
      `The App backend answered HTTP ${String(response.status)}`,
      {
        code: "HOST_FAILURE",
        retryable,
      },
    );
  const { reason, ref, where, gitStorage, approval } = stated.data;
  if (reason === "free_storage_full" && gitStorage !== undefined)
    return new AppGitStorageFullError(gitStorage);
  const options: AppErrorOptions = {
    code: reasonCode[reason],
    // A timeout's outcome is unknown, so never invite a blind retry.
    retryable:
      reason === "approval_required" ||
      reason === "not_offered" ||
      reason === "timed_out" ||
      reason === "free_storage_full"
        ? false
        : retryable,
    reason,
  };
  const approved: AppErrorOptions =
    approval === undefined ? options : { ...options, approval };
  const detailed: AppErrorOptions =
    ref === undefined ? approved : { ...approved, ref };
  return new AppError(
    `The App backend failed: ${reason}`,
    where === undefined ? detailed : { ...detailed, where },
  );
}
