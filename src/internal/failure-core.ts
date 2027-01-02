import { correlationKey } from "@fungi.computer/cairn";
import { localFailure, registerFailure } from "./failure-owned.js";
import * as z from "zod";
import { appBodySizeMessage, type AppBodySize } from "./app-body-limit.js";
import { maxAppMethodRefusalMessage } from "../method-refusal.js";
import { describeFailureChain } from "@fungi.computer/puffball/failure-facts";
import { unsyncedMessage } from "../computer-contracts.js";

/**
 * The closed set of reasons a host states when an App could not run a request.
 * Each names one cause a person can act on or report; private backend messages
 * and guest-authored text never appear here.
 */
const backendFailureReasons = [
  /** Team App authority could not be read; retrying shortly may work. */
  "unavailable",
  /** The host could not check the Computer's command access. */
  "command_access",
  /** The host could not prepare the Computer permission. */
  "authority_error",
  "exec_isolation_required",
  "execution_not_admitted",
  "artifact_unavailable",
  "disabled",
  /** The Instance deadline passed; the outcome is not known. */
  "timed_out",
  /** The App's access was revoked or narrowed while it was working. */
  "permission_changed",
  /** A verified read method attempted a write. */
  "read_only",
  /** A declared operation lacks the installation owner's approval. */
  "approval_required",
  /** A reply from one of the App's connections did not match its contract: our bug. */
  "binding_reply_invalid",
  /** The App's own backend failed on this request. */
  "backend_error",
  /** The unfunded App has used its SQLite page allowance. */
  "free_storage_full",
  /** The request was cancelled before it finished. */
  "cancelled",
  /** The Team's Apps are being restored from storage; retrying shortly works. */
  "restoring",
  /** The Team's shard is still starting; retrying shortly works. */
  "starting",
  /** Every execution slot is in use right now; retrying shortly works. */
  "capacity",
  /** A Team permission change is still being applied; retrying shortly works. */
  "permissions_updating",
  /** The host's Git storage cannot be reached; retrying shortly works. */
  "git_unavailable",
  /** The host's own database can't be reached; retrying shortly works. */
  "database_unavailable",
  /** The request was larger than the App accepts. */
  "request_too_large",
  /** The App does not offer what was asked for. */
  "not_offered",
  /** Anything else the host cannot classify: our bug, always with a `ref`. */
  "internal",
] as const;
/** Where a connection's reply was unreadable: host-known names and a field path, never values. */
export const appFailureWhereSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    binding: z.string().min(1).max(64),
    method: z.string().min(1).max(128),
    path: z.string().max(256),
  }),
);
/** A decoded {@link appFailureWhereSchema} value. */
export type AppFailureWhere = z.output<typeof appFailureWhereSchema>;

/** Host-known App and capability whose declared operation awaits consent. */
export const appApprovalRequiredSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    appName: z.string().min(1).max(128),
    capability: z.string().min(1).max(128),
  }),
);
/** The approval a refused binding needs; no guest-authored exception text. */
export type AppApprovalRequired = z.output<typeof appApprovalRequiredSchema>;
/** Canonical Git storage measurements safe to carry through a host refusal. */
export const appGitStorageUsageSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    usedBytes: z.number().int().nonnegative(),
    writeBytes: z.number().int().nonnegative(),
    limitBytes: z.number().int().positive(),
  }),
);
/** Decoded canonical Git byte measurements. */
export type AppGitStorageUsage = z.output<typeof appGitStorageUsageSchema>;

/** The sizes behind a `request_too_large` refusal, as the caller knows them. */
export const appBodySizeSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({
    bytes: z.number().int().nonnegative(),
    limit: z.number().int().positive().optional(),
  }),
);

/** Host-owned capacity copy, shared with the SDK's error presentation. */
export const appDeliveryRefusedMessage =
  "Fungi is busy right now. Try opening the App again in a minute.";

/** Capacity copy for a Team whose funding admission is unfunded. */
export const unfundedAppDeliveryRefusedMessage =
  "The free App slots are all in use. Try opening the App again in a minute.";

/**
 * What a Team reads instead of "add credit" while its automatic refill is on
 * its way. A host states it as the message or `detail` of an
 * `INSUFFICIENT_CREDIT` failure; only `detail` survives a thrown failure's trip
 * to an App. Readers released before it use that code's own copy.
 */
export const creditRefillingMessage =
  "Your Team’s automatic refill is on its way. Try again in a few minutes.";

/**
 * What a Team reads instead of "add credit" when it just paid for Pro and the
 * plan's credit is not here yet. Hosts state it as `creditRefillingMessage`.
 */
export const creditArrivingMessage =
  "Your payment went through, and your plan’s credit is on its way. Try again in a few minutes.";

/**
 * What a Team reads instead of "add credit" while a disputed card payment is on
 * hold, or once credit was spent that a refund or lost dispute took back. New
 * credit covers that first, so an amount alone may not help. Hosts state these
 * the same way as `creditRefillingMessage`.
 */
export const creditTakenBackMessages = {
  on_hold:
    "A card payment for your Team is disputed, so its credit is on hold. What is left does not cover this. Billing shows how much to add.",
  owed: "Your Team already spent credit from a payment that was taken back. Add credit in Billing; it pays that first.",
} as const;

/**
 * What a Team reads instead of "add credit" while running work holds the rest of
 * its credit. Hosts state it the same way as `creditRefillingMessage`.
 */
export const creditHeldMessage =
  "Work that is still running holds the rest of your Team’s credit. Try again in a moment.";

/** Inference's pre-provider hold explanation, before its support and Billing links. */
export const creditHeldTurnMessage =
  "Nothing was charged for this turn. Wait a moment: some work for your Team is still running, or we are waiting for its final charge. Credit is set aside for that work, and the rest does not cover this turn. Try again in a moment.";

/**
 * What a Team reads once its invite's credit ran out its days unused. `amount`
 * is dollars, such as "1", and `day` the month and day, such as "January 8".
 */
export const starterCreditEndedMessage = (amount: string, day: string) =>
  `Your $${amount} starter credit ended on ${day}. Add credit to keep going.`;

/** Exactly what `starterCreditEndedMessage` builds, whatever its amount and day. */
const starterCreditEnded =
  /^Your \$\d{1,4}(?:\.\d{2})? starter credit ended on [A-Z][a-z]+ \d{1,2}\. Add credit to keep going\.$/u;

/** Titles by the exact words a host may state as the reason credit is missing. */
const creditCauses: ReadonlyMap<string, Omit<CopyEntry, "message">> = new Map([
  [creditRefillingMessage, { title: "Refill on its way" }],
  [creditHeldMessage, { title: "Credit on hold" }],
  [creditArrivingMessage, { title: "Credit on its way" }],
  [
    creditTakenBackMessages.on_hold,
    { title: "Credit on hold", action: "billing" },
  ],
  [creditTakenBackMessages.owed, { title: "Credit owed", action: "billing" }],
]);

function creditCauseEntry(words: string) {
  // The answer projection removes Markdown links, not the Hub's Billing footer.
  const footer = " Billing shows it.";
  const cause = words.endsWith(footer) ? words.slice(0, -footer.length) : words;
  if (starterCreditEnded.test(cause))
    return { title: "Starter credit ended", action: "billing" } as const;
  return (
    creditCauses.get(cause) ??
    (words.startsWith(creditHeldTurnMessage + " ")
      ? creditCauses.get(creditHeldMessage)
      : undefined)
  );
}

/** Whether a host's words say why credit is missing, so they stand as they are. */
export const isCreditCause = (words: string | undefined): words is string =>
  words !== undefined && creditCauseEntry(words) !== undefined;

function creditCauseCopy(words: string | undefined): CopyEntry | undefined {
  const cause = words === undefined ? undefined : creditCauseEntry(words);
  return cause === undefined || words === undefined
    ? undefined
    : { ...cause, message: words };
}

/** Facts for a credit notice, read for the current person, never saved with a request. */
export const creditNoticeFactsSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    canAddCredit: z.boolean(),
    ownerName: z.string().trim().min(1).max(128).optional(),
    availableUsd: z.number().nonnegative().optional(),
  }),
);
/** Only the current person's authorized notice projection, not a Billing grant. */
export type CreditNoticeFacts = z.output<typeof creditNoticeFactsSchema>;
/** The work the existing notice describes; no model-specific price is invented here. */
export type CreditRefusalSubject =
  "picture" | "video" | "voice" | "music" | "answer";
/** The shared words, and only the funding action this person may take. */
export type CreditRefusalDescription = Readonly<{
  title: string;
  message: string;
  action?: "billing";
  payerMessage?: string;
}>;

/** The one generic title used by Apps, the host and the Agent's answer. */
export const creditRefusalTitle = "Your Team is out of credit";
const creditDollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 5,
});

/**
 * Wording, not admission: prices are existing Team estimates in Billing's
 * coefficient (100,000 per dollar). Missing facts stay missing. A caller may
 * attest beforeProvider only for a refusal before this try contacted it.
 */
export function describeCreditRefusal(
  input: Readonly<{
    subject?: CreditRefusalSubject;
    priceMilliunits?: number;
    facts?: CreditNoticeFacts;
    cause?: string;
    beforeProvider?: boolean;
  }> = {},
): CreditRefusalDescription {
  const cause = creditCauseCopy(input.cause);
  const price = input.priceMilliunits;
  const estimate =
    price !== undefined && Number.isSafeInteger(price) && price >= 0
      ? creditDollars.format(price / 100_000)
      : undefined;
  const balance = input.facts?.availableUsd;
  const available =
    balance !== undefined && Number.isFinite(balance) && balance >= 0
      ? creditDollars.format(balance)
      : undefined;
  const work = input.subject ?? "try";
  const message =
    cause?.message ??
    (estimate !== undefined && available !== undefined
      ? "This " +
        work +
        " costs about " +
        estimate +
        ", you have " +
        available +
        " left."
      : estimate !== undefined
        ? "This " + work + " costs about " + estimate + "."
        : available !== undefined
          ? "You have " + available + " left."
          : "Your Team does not have enough credit for this.");
  const needsPayment = cause === undefined || cause.action === "billing";
  const payment = !needsPayment
    ? {}
    : input.facts?.canAddCredit === true
      ? { action: "billing" as const }
      : {
          payerMessage:
            "Ask " +
            (input.facts?.ownerName ?? "your Team owner") +
            " to add credit.",
        };
  return {
    title: cause?.title ?? creditRefusalTitle,
    message:
      message +
      (input.beforeProvider === true
        ? " Nothing was charged for this try."
        : ""),
    ...payment,
  };
}

/** The closed set of reasons an AppError can state; every SDK and
 * host-reported failure is tagged with exactly one of these codes. */
export const appErrorCodes = [
  "APP_CONFIGURATION_FAILED",
  "APP_STORAGE_FULL",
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
  /** An App method declined the call; the error's message is the App's words. */
  "METHOD_REFUSED",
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
/** What anybody reads when our own database can't be reached. */
export const databaseUnavailableMessage =
  "We can't reach our database right now. Try again in a moment.";

/** Door refusals share the App failure transport and report-once law. */
export const doorErrorCodes = [
  "invalid_principal",
  "wrong_team",
  "unknown",
  "connection_lost",
  "timeout",
  "refused",
  "denied",
  "lease_expired",
  "actor_not_allowed",
  "suspended",
  "app_rail_unconfigured",
  "unavailable",
  /** The host's own database can't be reached; retrying shortly works. */
  "database_unavailable",
] as const;

const appErrorCodeSchema = /* @__PURE__ */ z.lazy(() => z.enum(appErrorCodes));

const codeReasons = {
  APP_CONFIGURATION_FAILED: "app_configuration_failed",
  APP_STORAGE_FULL: "free_storage_full",
  CANCELLED: "cancelled",
  CAPABILITY_DENIED: "capability_denied",
  CAPABILITY_REVOKED: "permission_changed",
  COMMAND_NOT_DECLARED: "command_not_declared",
  CONFLICT: "conflict",
  DAILY_LIMIT_REACHED: "daily_limit_reached",
  DELIVERY_PENDING: "delivery_pending",
  DELIVERY_REFUSED: "delivery_refused",
  DESKTOP_OBSERVATION_LIMIT_REACHED: "desktop_observation_limit_reached",
  DISCONNECTED: "disconnected",
  FILE_EXISTS: "file_exists",
  FILE_NOT_FOUND: "file_not_found",
  FILE_READ_ONLY: "file_read_only",
  FILE_TOO_LARGE: "file_too_large",
  HOST_FAILURE: "internal",
  HOST_UNSUPPORTED: "host_unsupported",
  IDENTITY: "identity",
  INSUFFICIENT_CREDIT: "insufficient_credit",
  INVALID_ARGUMENT: "invalid_argument",
  MEDIA_PROVIDER_FAILURE: "media_provider_failure",
  MEDIA_PROVIDER_FAILURE_UNCHARGED: "media_provider_failure_uncharged",
  METHOD_REFUSED: "method_refused",
  PROTOCOL: "protocol",
  SAFETY_FILTER_REFUSED: "safety_filter_refused",
  SELECTION_CHANGED: "selection_changed",
  SETUP_REQUIRED: "setup_required",
  TIMEOUT: "timed_out",
  BILLING_ACCESS_DENIED: "billing_access_denied",
  COMPUTER_BUSY: "computer_busy",
  COMPUTER_UNRESPONSIVE: "computer_unresponsive",
  COMPUTER_SAVE_FAILED: "computer_save_failed",
  COMPUTER_STOP_FAILED: "computer_stop_failed",
  COMPUTER_STORAGE_FULL: "computer_storage_full",
  COMPUTER_MACHINE_UNREACHABLE: "computer_machine_unreachable",
  COMPUTER_REFUSED: "computer_refused",
  PROCESS_REQUEST_ID_REQUIRED: "process_request_id_required",
} as const satisfies Record<(typeof appErrorCodes)[number], AppFailureReason>;

/** Every public failure names a closed cause, independent of an Error message. */
export const appFailureReasons = [
  "unavailable",
  "command_access",
  "authority_error",
  "exec_isolation_required",
  "execution_not_admitted",
  "artifact_unavailable",
  "disabled",
  "timed_out",
  "permission_changed",
  "read_only",
  "binding_reply_invalid",
  "backend_error",
  "free_storage_full",
  "cancelled",
  "restoring",
  "starting",
  "capacity",
  "permissions_updating",
  "git_unavailable",
  "database_unavailable",
  "request_too_large",
  "not_offered",
  "internal",
  "invalid_principal",
  "wrong_team",
  "unknown",
  "connection_lost",
  "timeout",
  "refused",
  "denied",
  "lease_expired",
  "actor_not_allowed",
  "suspended",
  "app_rail_unconfigured",
  "app_call_target_unavailable",
  "app_call_target_ambiguous",
  "app_repositories_unfilled",
  "app_store_unfilled",
  "app_hand_off_refused",
  "host_unsupported",
  "app_configuration_failed",
  "capability_denied",
  "command_not_declared",
  "conflict",
  "daily_limit_reached",
  "delivery_pending",
  "delivery_refused",
  "desktop_observation_limit_reached",
  "disconnected",
  "file_exists",
  "file_not_found",
  "file_read_only",
  "file_too_large",
  "identity",
  "insufficient_credit",
  "invalid_argument",
  "media_provider_failure",
  "media_provider_failure_uncharged",
  "method_refused",
  "protocol",
  "safety_filter_refused",
  "selection_changed",
  "setup_required",
  "billing_access_denied",
  "computer_busy",
  "computer_unresponsive",
  "computer_save_failed",
  "computer_stop_failed",
  "computer_storage_full",
  "computer_machine_unreachable",
  "computer_refused",
  "shell_silent",
  "terminal_connection_timeout",
  "process_request_id_required",
  "approval_required",
  "binding_not_granted",
  "binding_unavailable",
  "computer_stopped",
  "computer_starting",
  "unfunded_capacity_full",
  "not_found",
  "media_paused",
  "games_paused",
  "bazaar_listing_unavailable",
  "bazaar_listing_changed",
  "bazaar_subscription_exists",
  "bazaar_checkout_open",
  "bazaar_checkout_unconfirmed",
  "bazaar_payment_checking",
  "bazaar_seller_not_ready",
  "bazaar_payment_unavailable",
  "bazaar_payouts_unavailable",
  "bazaar_owner_required",
  "media_composition_unavailable",
  "media_format_mismatch",
  "media_permission_unchecked",
  "media_save_failed",
  "media_estimate_failed",
  "media_spending_unchecked",
  "media_spending_unrecorded",
  "media_billing_unavailable",
  "media_output_unusable",
  "media_output_uncharged",
  "media_refused_uncharged",
  "media_refused_maybe_charged",
  "media_output_unretained",
  "media_operation_unresolved",
  "media_in_progress",
  "media_interrupted",
] as const;
/** One cause understood by hosts, the App bridge and Caps. */
export type AppFailureReason = (typeof appFailureReasons)[number];
/** One closed failure reason, for a contract that carries a host's stated cause. */
export const appFailureReasonSchema: z.ZodType<AppFailureReason> =
  /* @__PURE__ */ z.lazy(() => z.enum(appFailureReasons));

/**
 * Reasons only a host may state: a door refusal, an access decision, and our
 * own bug with its host log reference. App-reachable encoders refuse them and
 * App-reachable decoders never read them; hosts carry them in their own
 * envelope.
 */
export const hostOwnedReasons = [
  ...doorErrorCodes,
  "shell_silent",
  "terminal_connection_timeout",
  "approval_required",
  "permission_changed",
  "read_only",
  "git_unavailable",
  "binding_reply_invalid",
  "internal",
  "media_paused",
  "games_paused",
  "bazaar_listing_unavailable",
  "bazaar_listing_changed",
  "bazaar_subscription_exists",
  "bazaar_checkout_open",
  "bazaar_checkout_unconfirmed",
  "bazaar_payment_checking",
  "bazaar_seller_not_ready",
  "bazaar_payment_unavailable",
  "bazaar_payouts_unavailable",
  "bazaar_owner_required",
  "media_composition_unavailable",
  "media_format_mismatch",
  "media_permission_unchecked",
  "media_save_failed",
  "media_estimate_failed",
  "media_spending_unchecked",
  "media_spending_unrecorded",
  "media_billing_unavailable",
  "media_output_unusable",
  "media_output_uncharged",
  "media_refused_uncharged",
  "media_refused_maybe_charged",
  "media_output_unretained",
  "media_operation_unresolved",
  "media_in_progress",
  "media_interrupted",
] as const satisfies readonly AppFailureReason[];

/** Whether only a host may state this reason. */
export function isHostOwnedReason(reason: AppFailureReason): boolean {
  return hostOwnedReasons.some((owned) => owned === reason);
}

/** One closed App error code from `appErrorCodes`. */
export type AppErrorCode = (typeof appErrorCodes)[number];

/** One pending-delivery refusal shared by admission and the shell. */
export type AppDeliveryPending = Readonly<{
  code: Extract<AppErrorCode, "DELIVERY_PENDING">;
}>;

/** The reason carried only by a delivery refusal, owned by its wire schema. */
export type AppDeliveryRefusalReason = "capacity" | "unfunded_capacity_full";

// Not keyed on `name`: Cap'n Web rebuilds a thrown AppError as a plain Error
// that keeps its fields but not its class or name. A plain object is not one.
const describedAppErrorSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({
    code: appErrorCodeSchema,
    retryable: z.boolean(),
    need: z.string().optional(),
    reason: z.string().optional(),
    detail: z.string().optional(),
    ref: z.string().optional(),
    where: z.unknown().optional(),
    approval: z.unknown().optional(),
    gitStorage: z.unknown().optional(),
    size: z.unknown().optional(),
  }),
);

/** The presentation fields of a thrown AppError, however it was rebuilt. */
function describedAppError(
  cause: unknown,
): z.output<typeof describedAppErrorSchema> | null {
  if (!(cause instanceof Error)) return null;
  const decoded = describedAppErrorSchema.safeParse(cause);
  return decoded.success ? decoded.data : null;
}

/** Whether a separately bundled SDK failure has the owned presentation fields. */
export function describesAppError(cause: unknown): boolean {
  return describedAppError(cause) !== null;
}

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
   * boot failure. It crosses to App copy: Computer chrome
   * (`describeComputerRefusal`) and `describeAppError` both word it, and each
   * surface renders one of them, so the person reads it once.
   */
  readonly detail?: string;
  /** For `binding_reply_invalid`: which connection, method and field. */
  readonly where?: AppFailureWhere;
  /** For `approval_required`: the App and capability awaiting owner approval. */
  readonly approval?: AppApprovalRequired;
  /** For a Git `free_storage_full`: the canonical byte measurements. */
  readonly gitStorage?: AppGitStorageUsage;
  /** For `request_too_large`: what was sent and the most the host takes. */
  readonly size?: AppBodySize;
};

const freeStorageFullMessage =
  "This App's storage is full. A Team owner can add credit for more space.";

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
  /** Which approval is missing, when the host said. */
  readonly approval: AppApprovalRequired | undefined;
  /** The Git storage measurements behind a refused push, when the host said. */
  readonly gitStorage: AppGitStorageUsage | undefined;
  /** The sizes behind a refused body, when known. */
  readonly size: AppBodySize | undefined;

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
    this.size = options.size;
  }
}

/** Host-owned storage refusal; the original quota/provider failure stays in cause. */
export class AppStorageFullError extends AppError {
  constructor(cause: unknown) {
    super(freeStorageFullMessage, {
      code: "APP_STORAGE_FULL",
      reason: "free_storage_full",
      retryable: false,
      cause,
    });
  }
}

/** Public quota copy; byte measurements stay in the structured failure for its owner. */
export function appGitStorageFullMessage(usage: AppGitStorageUsage): string {
  return usage.usedBytes >= usage.limitBytes
    ? freeStorageFullMessage
    : "This change doesn't fit in the App's remaining storage. Save less. A Team owner can add credit for more space.";
}

/** Git ingress refused before mutation; the reservation's measurements remain its cause. */
export class AppGitStorageFullError extends AppError {
  declare readonly gitStorage: AppGitStorageUsage;
  constructor(usage: AppGitStorageUsage) {
    const parsed = appGitStorageUsageSchema.parse(usage);
    super(appGitStorageFullMessage(parsed), {
      code: "APP_STORAGE_FULL",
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
  const parsed = needSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function setupMessage(need: string | undefined): string {
  return `This needs ${need ?? "setup"} first.`;
}

// User-facing wording approved by Levi; keep it in one reviewable table.
const errorCopy = {
  APP_STORAGE_FULL: {
    title: "App storage is full",
    message: freeStorageFullMessage,
  },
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
      "The Computer stopped responding. Try again or ask its owner to restart it.",
  },
  COMPUTER_SAVE_FAILED: {
    title: "Computer files not saved",
    message:
      "The Computer's files could not be saved. It is still running. Saving is tried again, and it stops once every file is saved.",
  },
  COMPUTER_STOP_FAILED: {
    title: "Computer not stopped",
    message: "The Computer did not stop. Press Stop again.",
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
  // A code with no stated reason: say only what is known, never that the
  // host went silent (it answered) or that a reload will help.
  HOST_FAILURE: {
    title: "Couldn't complete the request",
    message:
      "The server failed and didn't record why. Try again; if it repeats, report the time and what you clicked.",
  },
  HOST_UNSUPPORTED: {
    title: "Not available here",
    message: "That isn't available here. The App may need an update.",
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
    title: creditRefusalTitle,
    message: "Your Team does not have enough credit for this.",
    action: "billing",
  },
  INVALID_ARGUMENT: {
    title: "Request not accepted",
    message: "Some of the details weren't usable. Check them and try again.",
  },
  MEDIA_PROVIDER_FAILURE: {
    title: "Generation failed",
    message:
      "The model couldn't complete this generation, and it may still have been charged. Change the prompt or model and send again.",
  },
  MEDIA_PROVIDER_FAILURE_UNCHARGED: {
    title: "Generation failed",
    message:
      "The model couldn't complete this generation. You weren't charged. Change the prompt or model and send again.",
  },
  METHOD_REFUSED: {
    title: "Request refused",
    message: "The App refused this request.",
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
    title: "The App failed",
    message: "The App failed on this request and didn't say why. Try again.",
  },
} satisfies Readonly<Record<AppErrorCode | "UNKNOWN", CopyEntry>>;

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
    message: "This App needs something to run that isn't available here.",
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
  approval_required: () => ({
    title: "App approval needed",
    message: "This App needs your approval. Open App permissions to review it.",
    action: "grant",
  }),
  read_only: () => ({
    title: "Read-only action",
    message: "This action may only read data; it cannot make changes.",
  }),
  permission_changed: () => ({
    title: "Access changed",
    message:
      "This App's access changed while it was working. Review its permissions.",
    action: "grant",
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
  git_unavailable: () => ({
    title: "Git is not reachable",
    message:
      "Git can't be reached right now. What you saved is still there. Try again in a minute.",
  }),
  database_unavailable: () => ({
    title: "Our database is not reachable",
    message: databaseUnavailableMessage,
  }),
  not_offered: () => ({
    title: "App can't do that",
    message: "This App doesn't offer that.",
  }),
  free_storage_full: () => ({
    title: "App storage is full",
    message: freeStorageFullMessage,
  }),
} satisfies Readonly<
  Record<
    Exclude<
      (typeof backendFailureReasons)[number],
      "internal" | "binding_reply_invalid" | "backend_error"
    >,
    () => CopyEntry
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
  reference: "inline" | "separate" = "inline",
): ErrorDescription {
  const error = describedAppError(cause);
  if (error === null) return { ...errorCopy.UNKNOWN, retryable: false };
  const size = appBodySizeSchema.safeParse(error.size);
  if (error.reason === "request_too_large" && size.success)
    return {
      title: "Request too large",
      message: appBodySizeMessage("This request", size.data),
      retryable: false,
    };
  if (error.reason !== undefined) {
    const where = appFailureWhereSchema.safeParse(error.where);
    const approval = appApprovalRequiredSchema.safeParse(error.approval);
    const gitStorage = appGitStorageUsageSchema.safeParse(error.gitStorage);
    const ref = referenceSchema.safeParse(error.ref);
    const need = needSchema.safeParse(error.need);
    const detail = sentenceSchema.safeParse(error.detail);
    const stated = describableFailureSchema.safeParse({
      reason: error.reason,
      retryable: error.retryable,
      ...(ref.success && { ref: ref.data }),
      ...(need.success && { need: need.data }),
      ...(detail.success && { detail: detail.data }),
      ...(where.success && { where: where.data }),
      ...(approval.success && { approval: approval.data }),
      ...(gitStorage.success && { gitStorage: gitStorage.data }),
    });
    // A reason outside the closed vocabulary is our bug: reported once.
    const failure: DescribableFailure = stated.success
      ? stated.data
      : seal(cause, "app.describe");
    const copy = describeFailure(failure, reference);
    const action = copy.action ?? (failure.retryable ? "retry" : undefined);
    const description = {
      title: copy.title,
      message: copy.message,
      retryable: failure.retryable,
    };
    return action ? { ...description, action } : description;
  }
  if (error.code === "INSUFFICIENT_CREDIT") {
    const stated =
      creditCauseCopy(error.detail) ??
      creditCauseCopy(cause instanceof Error ? cause.message : undefined);
    if (stated !== undefined) return { ...stated, retryable: error.retryable };
  }
  if (error.code === "METHOD_REFUSED") {
    const words = refusalWordsSchema.safeParse(
      cause instanceof Error ? cause.message : undefined,
    );
    if (words.success)
      return {
        title: errorCopy.METHOD_REFUSED.title,
        message: words.data,
        retryable: error.retryable,
      };
  }
  const entry: CopyEntry = errorCopy[error.code];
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
  return action ? { ...description, action } : description;
}

/**
 * Report safe cause facts; private diagnostics stay with the host's reporter.
 * A `subject` names the App command concerned and is printed only when it is
 * a plain `app/command` identifier, such as `app_inkcap/save`. A denied
 * capability is the host's answer, not a defect, so it is never reported,
 * whether it is thrown here or rebuilt by Cap'n Web from a host's refusal.
 */
export function reportCatchFailure(
  operation: string,
  cause: unknown,
  subject?: string,
): void {
  if (describedAppError(cause)?.code === "CAPABILITY_DENIED") return;
  const plainSubject = z
    .string()
    .regex(/^[\w.-]{1,160}\/[\w.-]{1,160}$/u)
    .safeParse(subject);
  seal(cause, operation, (failure, original) => {
    const code = z
      .object({
        code: z.union([appErrorCodeSchema, z.enum(appFailureReasons)]),
      })
      .safeParse(original);
    console.error(
      JSON.stringify({
        source: "agar",
        operation,
        reason: failure.reason,
        ref: failure.ref,
        failureKind: original instanceof Error ? "Error" : "NonErrorThrown",
        ...(code.success && { code: code.data.code }),
        ...(plainSubject.success && { subject: plainSubject.data }),
        cause: describeFailureChain(original),
      }),
    );
  });
}

// References are opaque host log IDs: invocation/frame families and fresh correlations.
/** A host log reference a person can quote back. */
export const referenceSchema: z.ZodType<string> = /* @__PURE__ */ z.lazy(() =>
  z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/u),
);
const doorReferenceSchema = /* @__PURE__ */ z.lazy(() => z.uuidv4());
/** An App-facing platform code can grow without changing the App contract.
 * Hosts still admit causes through their canonical closed vocabularies.
 * Uses the existing failure-stage wire bound. */
export const platformFailureCodeSchema = /* @__PURE__ */ z.lazy(() =>
  z.string().min(1).max(256),
);
const sentenceSchema = /* @__PURE__ */ z.lazy(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/u),
);

const needSchema = /* @__PURE__ */ z.lazy(() => z.string().min(1).max(80));
export const refusalWordsSchema = /* @__PURE__ */ z.lazy(() =>
  z.string().min(1).max(maxAppMethodRefusalMessage),
);
// Built on first use: idle host isolates keep no failure schemas alive.
const failureFields = () => ({
  retryable: z.boolean(),
  // Null means the producer minted a reference but has not reported it yet.
  stage: platformFailureCodeSchema.nullable().optional(),
  need: needSchema.optional(),
  where: appFailureWhereSchema.optional(),
  detail: sentenceSchema.optional(),
  approval: appApprovalRequiredSchema.optional(),
  gitStorage: appGitStorageUsageSchema.optional(),
});
const normalFailureSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    ...failureFields(),
    reason: z
      .enum(appFailureReasons)
      .exclude(["internal", "binding_reply_invalid"]),
    ref: referenceSchema.optional(),
  }),
);
const internalFailureSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    ...failureFields(),
    reason: z.enum(["internal", "binding_reply_invalid"]),
    ref: referenceSchema,
  }),
);
/**
 * What a local AppError states for its copy. A reference is optional here:
 * describing a failure never reports it again or mints a second one.
 */
const describableFailureSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({
    ...failureFields(),
    reason: z.enum(appFailureReasons),
    ref: referenceSchema.optional(),
  }),
);
export type DescribableFailure = z.output<typeof describableFailureSchema>;

/** The one failure grammar, shared by data, HTTP and owned RPC adapters. */
export const appFailureWireSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([normalFailureSchema, internalFailureSchema]),
);
/** Plain failure data; React receives its projection without Effect.
 * A null stage means a reference was minted but not reported; a named stage records its first host report. */
export type AppFailureWire = z.output<typeof appFailureWireSchema>;

/** The Door's existing result-value contract derives its fields from the same owner. */
export const doorFailureSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    code: /* @__PURE__ */ z.enum(doorErrorCodes),
    ref: doorReferenceSchema,
    stage: /* @__PURE__ */ platformFailureCodeSchema.nullable(),
  }),
);
/** The Door's result fields; causes stay with its host reporter. */
export type DoorFailure = z.output<typeof doorFailureSchema>;
/** The original cause is delivered only to the reporting host, never to the wire. */
export type FailureReporter = (failure: AppFailureWire, cause: unknown) => void;

const additionalReasonCodes = {
  shell_silent: "TIMEOUT",
  terminal_connection_timeout: "TIMEOUT",
  unavailable: "HOST_FAILURE",
  command_access: "HOST_FAILURE",
  authority_error: "HOST_FAILURE",
  exec_isolation_required: "HOST_UNSUPPORTED",
  execution_not_admitted: "CAPABILITY_DENIED",
  artifact_unavailable: "HOST_FAILURE",
  disabled: "HOST_UNSUPPORTED",
  read_only: "HOST_FAILURE",
  binding_reply_invalid: "HOST_FAILURE",
  backend_error: "HOST_FAILURE",
  restoring: "HOST_FAILURE",
  starting: "HOST_FAILURE",
  capacity: "DELIVERY_REFUSED",
  permissions_updating: "HOST_FAILURE",
  git_unavailable: "HOST_FAILURE",
  database_unavailable: "HOST_FAILURE",
  request_too_large: "INVALID_ARGUMENT",
  not_offered: "HOST_UNSUPPORTED",
  invalid_principal: "IDENTITY",
  wrong_team: "CAPABILITY_DENIED",
  unknown: "HOST_FAILURE",
  connection_lost: "HOST_FAILURE",
  timeout: "TIMEOUT",
  refused: "HOST_FAILURE",
  denied: "CAPABILITY_DENIED",
  lease_expired: "CAPABILITY_DENIED",

  actor_not_allowed: "CAPABILITY_DENIED",
  suspended: "CAPABILITY_DENIED",
  app_rail_unconfigured: "SETUP_REQUIRED",
  app_call_target_unavailable: "HOST_UNSUPPORTED",
  app_call_target_ambiguous: "CONFLICT",
  app_repositories_unfilled: "SETUP_REQUIRED",
  app_store_unfilled: "SETUP_REQUIRED",
  app_hand_off_refused: "CONFLICT",
  approval_required: "CAPABILITY_DENIED",
  binding_not_granted: "CAPABILITY_DENIED",
  binding_unavailable: "HOST_UNSUPPORTED",
  computer_stopped: "COMPUTER_REFUSED",
  computer_starting: "COMPUTER_BUSY",
  unfunded_capacity_full: "DELIVERY_REFUSED",
  not_found: "HOST_UNSUPPORTED",
  media_paused: "HOST_UNSUPPORTED",
  games_paused: "HOST_UNSUPPORTED",
  bazaar_listing_unavailable: "HOST_UNSUPPORTED",
  bazaar_listing_changed: "CONFLICT",
  bazaar_subscription_exists: "CONFLICT",
  bazaar_checkout_open: "CONFLICT",
  bazaar_checkout_unconfirmed: "HOST_UNSUPPORTED",
  bazaar_payment_checking: "CONFLICT",
  bazaar_seller_not_ready: "HOST_UNSUPPORTED",
  bazaar_payment_unavailable: "HOST_UNSUPPORTED",
  bazaar_payouts_unavailable: "HOST_UNSUPPORTED",
  bazaar_owner_required: "CAPABILITY_DENIED",
  media_composition_unavailable: "HOST_UNSUPPORTED",
  media_format_mismatch: "HOST_FAILURE",
  media_permission_unchecked: "HOST_FAILURE",
  media_save_failed: "HOST_FAILURE",
  media_estimate_failed: "HOST_FAILURE",
  media_spending_unchecked: "HOST_FAILURE",
  media_spending_unrecorded: "HOST_FAILURE",
  media_billing_unavailable: "HOST_FAILURE",
  media_output_unusable: "HOST_FAILURE",
  media_output_uncharged: "HOST_FAILURE",
  media_refused_uncharged: "SAFETY_FILTER_REFUSED",
  media_refused_maybe_charged: "SAFETY_FILTER_REFUSED",
  media_output_unretained: "HOST_FAILURE",
  media_operation_unresolved: "HOST_FAILURE",
  media_in_progress: "HOST_FAILURE",
  media_interrupted: "HOST_FAILURE",
} as const satisfies Record<
  Exclude<AppFailureReason, (typeof codeReasons)[AppErrorCode]>,
  AppErrorCode
>;
/** The existing AppError code is a projection; wire reasons retain the real cause. */
export function appFailureCode(reason: AppFailureReason): AppErrorCode {
  const legacy = appErrorCodes.find((code) => codeReasons[code] === reason);
  return appErrorCodeSchema.parse(
    legacy ??
      Object.entries(additionalReasonCodes).find(
        ([key]) => key === reason,
      )?.[1],
  );
}

/** Closed host refusal grammar, projected from the common failure fields. */
export const appBackendRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.literal("App execution unavailable"),
    reason: z.enum(backendFailureReasons),
    ref: referenceSchema.optional(),
    where: appFailureWhereSchema.optional(),
    approval: appApprovalRequiredSchema.optional(),
    gitStorage: appGitStorageUsageSchema.optional(),
  }),
);

const reportFailure: FailureReporter = (failure, cause) => {
  console.error(
    JSON.stringify({
      event: "app_failure",
      ...failure,
      cause: describeFailureChain(cause),
    }),
  );
};

/** Report at the first owned boundary, retaining its reference at every later hop. */
export function reportFailureAt(
  failure: AppFailureWire | null,
  cause: unknown,
  stage: string,
  report: FailureReporter = reportFailure,
): AppFailureWire {
  if (failure?.ref !== undefined && failure.stage !== null) return failure;
  const reported = appFailureWireSchema.parse({
    ...(failure ?? { reason: "internal", retryable: false }),
    ref: failure?.ref ?? correlationKey(),
    stage,
  });
  report(reported, cause);
  return reported;
}

function fromAppError(error: AppError): AppFailureWire {
  const reason = error.reason ?? codeReasons[error.code];
  const candidate: Omit<AppFailureWire, "ref"> & { ref?: string } = {
    reason,
    retryable: error.retryable,
    ...(error.need !== undefined && { need: error.need }),
    ...(error.ref !== undefined && { ref: error.ref }),
    ...(error.where !== undefined && { where: error.where }),
    ...(error.detail !== undefined && { detail: error.detail }),
    ...(error.approval !== undefined && { approval: error.approval }),
    ...(error.gitStorage !== undefined && { gitStorage: error.gitStorage }),
  };
  if (
    (reason === "internal" || reason === "binding_reply_invalid") &&
    candidate.ref === undefined
  ) {
    candidate.ref = correlationKey();
    candidate.stage = null;
  }
  const parsed = appFailureWireSchema.safeParse(candidate);
  const failure = parsed.success
    ? parsed.data
    : reportFailureAt(null, error, "app.error");
  registerFailure(error, failure);
  return failure;
}

/** Only local owned errors are classified; message-shaped provider errors remain defects. */
export function seal(
  cause: unknown,
  stage: string,
  report: FailureReporter = reportFailure,
): AppFailureWire {
  const remembered = localFailure(cause);
  const failure =
    remembered ?? (cause instanceof AppError ? fromAppError(cause) : null);
  const result = reportFailureAt(failure, cause, stage, report);
  if (cause instanceof Error) registerFailure(cause, result);
  return result;
}

/** Serialize a local failure once; private diagnostic text never crosses the page wire. */
export function appErrorData(cause: unknown): AppFailureWire {
  if (!(cause instanceof AppError)) return seal(cause, "app.rpc");
  const failure = localFailure(cause) ?? fromAppError(cause);
  return failure.reason === "internal" ||
    failure.reason === "binding_reply_invalid"
    ? seal(cause, "app.rpc")
    : failure;
}
/** Restore the typed page failure through the one wire grammar. */
export function toAppError(failure: AppFailureWire): AppError {
  const described = describeFailure(failure);
  const error =
    failure.reason === "free_storage_full" && failure.gitStorage !== undefined
      ? new AppGitStorageFullError(failure.gitStorage)
      : new AppError(described.message, {
          ...failure,
          code: appFailureCode(failure.reason),
        });
  registerFailure(error, failure);
  return error;
}

/** Decode untrusted failure data with the shared wire grammar. */
export function fromData(input: unknown): AppFailureWire {
  return decodedFailure(appFailureWireSchema.safeParse(input));
}
function decodedFailure(
  parsed: ReturnType<typeof appFailureWireSchema.safeParse>,
): AppFailureWire {
  return parsed.success
    ? parsed.data
    : reportFailureAt(null, parsed.error, "failure.data");
}
/** Plain failure projection owned by Agar; Caps owns placement and React rendering. */
export type UiFailure = Readonly<{
  kind: AppFailureReason;
  message: string;
  action:
    | "retry"
    | "start_computer"
    | "approve"
    | "add_credit"
    | "reconnect"
    | "setup"
    | null;
  retryable: boolean;
  ref?: string;
}>;

const specificCopy = {
  binding_not_granted: {
    title: "Access needed",
    message: "This App has not been granted access to that connection.",
    action: "grant",
  },
  binding_unavailable: {
    title: "Connection unavailable",
    message: "This App needs a connection that isn't available here.",
  },
  computer_stopped: {
    title: "Computer stopped",
    message: "Start the Computer to continue.",
  },
  computer_starting: {
    title: "Computer starting",
    message: "The Computer is starting. Try again in a moment.",
  },
  invalid_principal: {
    title: "Sign in again",
    message: "Your caller identity could not be verified.",
    action: "reconnect",
  },
  connection_lost: {
    title: "Connection lost",
    message: "The connection to the Agent was lost. Try again.",
  },
  timeout: {
    title: "Agent timed out",
    message: "The Agent took too long to answer. Try again.",
  },
  refused: {
    title: "Connection refused",
    message: "The Agent refused the connection. Try again.",
  },
  denied: {
    title: "Access denied",
    message: "This App cannot use that Computer.",
  },
  lease_expired: {
    title: "Access expired",
    message: "Access to this Computer expired. Refresh and try again.",
  },
  wrong_team: { title: "Not found", message: "Not found." },
  actor_not_allowed: {
    title: "Access denied",
    message: "Your account is not allowed to do that.",
  },
  suspended: {
    title: "Team suspended",
    message:
      "This Team is suspended. Its owner can write to support@fungi.computer.",
  },
  app_rail_unconfigured: {
    title: "App setup needed",
    message:
      "Apps can't run on this server yet. It still needs setting up; you did nothing wrong.",
    action: "setup",
  },
  unfunded_capacity_full: {
    title: "App slots are in use",
    message: unfundedAppDeliveryRefusedMessage,
  },
  not_found: { title: "Not found", message: "Not found." },
  media_paused: {
    title: "Media generation paused",
    message:
      "Image, video and audio generation is paused for now. Nothing was made, and you weren't charged.",
  },
  games_paused: {
    title: "Games paused",
    message: "Games are coming later.",
  },
  bazaar_listing_unavailable: {
    title: "Listing unavailable",
    message: "This listing isn't available right now.",
  },
  bazaar_listing_changed: {
    title: "Listing changed",
    message:
      "This listing or your Team's Apps changed while you were acting. Reload the Bazaar and try again.",
  },
  bazaar_subscription_exists: {
    title: "Already subscribed",
    message:
      "Your Team already has a subscription to this App. Choose Manage subscription in the Bazaar or Billing to change or cancel it.",
  },
  bazaar_checkout_open: {
    title: "Checkout already open",
    message:
      "Your Team already has a Checkout open for this App. Finish it, or wait up to an hour for it to expire, then try again.",
  },
  bazaar_checkout_unconfirmed: {
    title: "Earlier Checkout unanswered",
    message:
      "Stripe didn't answer about your Team's earlier Checkout for this App, so nothing new was started. If you already paid there, the App arrives by itself; otherwise try again in a minute.",
  },
  bazaar_payment_checking: {
    title: "Checking your payment",
    message:
      "Stripe is still confirming your Team's payment for this App. You can install the App as soon as that is done. You don't need to pay again.",
  },
  bazaar_seller_not_ready: {
    title: "Seller not ready",
    message: "This seller can't take payments yet. Try again later.",
  },
  bazaar_payment_unavailable: {
    title: "Payment unavailable",
    message:
      "Stripe didn't open a Checkout, so you weren't charged. Try again in a minute.",
  },
  bazaar_payouts_unavailable: {
    title: "Payouts unavailable",
    message: "Payouts aren't ready on our side yet. We've been told.",
  },
  bazaar_owner_required: {
    title: "Owner needed",
    message: "Ask a Team owner to install this App or manage its subscription.",
  },
  media_composition_unavailable: {
    title: "Composition unavailable",
    message:
      "Combining saved media isn't available here. Nothing was made, and you weren't charged.",
  },
  media_format_mismatch: {
    title: "Wrong image format",
    message:
      "The model didn't return the image format you asked for, so nothing was saved and you weren't charged. Start a new request.",
  },
  media_permission_unchecked: {
    title: "Permission not checked",
    message:
      "Permission for this couldn't be checked. Retry this request; that won't charge twice.",
  },
  media_save_failed: {
    title: "Couldn't save",
    message:
      "The result was made but couldn't be saved. Retry this request to save it; that won't charge twice.",
  },
  media_estimate_failed: {
    title: "Couldn't estimate",
    message:
      "The inputs couldn't be prepared or priced, so nothing was made and you weren't charged. Check the reference files and retry.",
  },
  media_spending_unchecked: {
    title: "Spending limit not checked",
    message:
      "Today's spending limit couldn't be checked, so nothing was made. Try again.",
  },
  media_spending_unrecorded: {
    title: "Spending not recorded",
    message:
      "This couldn't be added to today's spending. Retry this request; that won't charge twice.",
  },
  media_billing_unavailable: {
    title: "Billing unavailable",
    message:
      "Billing couldn't be reached for this. Retry this request; that won't charge twice.",
  },
  media_output_unusable: {
    title: "Unusable result",
    message:
      "The model returned a result that can't be used, so nothing was saved. It may still have been charged.",
  },
  media_output_uncharged: {
    title: "Unusable result",
    message:
      "The model returned a result that can't be used, so nothing was saved and you weren't charged. Start a new request.",
  },
  media_refused_uncharged: {
    title: "Generation refused",
    message:
      "The model refused this generation, and you weren't charged. Change the prompt or reference image and send again.",
  },
  media_refused_maybe_charged: {
    title: "Generation refused",
    message:
      "The model refused this generation, and it may still have been charged. Change the prompt or reference image and send again.",
  },
  media_output_unretained: {
    title: "Couldn't keep the result",
    message:
      "The result couldn't be kept or read back. Retry this request; that won't charge twice.",
  },
  media_operation_unresolved: {
    title: "Generation unresolved",
    message:
      "We can't tell yet whether this finished or was charged. Retry this request to check; that won't charge twice.",
  },
  media_in_progress: {
    title: "Still generating",
    message:
      "This is still being made. Retry this request in a moment to check on it; that won't charge twice.",
  },
  media_interrupted: {
    title: "Generation interrupted",
    message:
      "This stopped before it finished, and it may still have been charged. Start a new request.",
  },
  shell_silent: {
    title: "The shell didn't answer",
    message: "The shell didn't answer.",
  },
  terminal_connection_timeout: {
    title: "The terminal connection didn't answer within 90 seconds",
    message: "The terminal connection didn't answer within 90 seconds.",
  },
  app_call_target_unavailable: {
    title: "An App is missing",
    message:
      "This needs an App that isn't installed or enabled. Ask a Team owner.",
  },
  app_repositories_unfilled: {
    title: "No App for repositories",
    message:
      "No App is chosen for repositories. A Team owner or admin chooses one in Settings, Default Apps. On your own Oyster, the built-in Bonsai has this job: keep it enabled.",
  },
  app_store_unfilled: {
    title: "No App for the store",
    message:
      "No App is chosen for the store. A Team owner or admin chooses one in Settings, Default Apps. On your own Oyster, the built-in Bazaar has this job: keep it enabled.",
  },
  app_call_target_ambiguous: {
    title: "More than one App",
    message:
      "This needs an App that is enabled more than once. Ask a Team owner.",
  },
  app_hand_off_refused: {
    title: "The App didn't open",
    message: "An App couldn't take the request. Open that App and try again.",
  },
} satisfies Partial<Record<AppFailureReason, CopyEntry>>;

export function describeFailure(
  failure: DescribableFailure,
  reference: "inline" | "separate" = "inline",
): ErrorCopy & Pick<ErrorDescription, "action"> {
  const creditCause =
    failure.reason === "insufficient_credit"
      ? creditCauseCopy(failure.detail)
      : undefined;
  if (creditCause !== undefined) return creditCause;
  if (failure.reason === "computer_refused" && failure.detail !== undefined)
    return { title: "Computer refused the request", message: failure.detail };
  // The host names the App that could not take the request, and why.
  if (failure.reason === "app_hand_off_refused" && failure.detail !== undefined)
    return { title: "The App didn't open", message: failure.detail };

  if (failure.reason === "approval_required" && failure.approval !== undefined)
    return {
      title: "App approval needed",
      message: `${failure.approval.appName} needs your approval for ${failure.approval.capability}. Open App permissions to review it.`,
      action: "grant",
    };
  if (
    failure.reason === "free_storage_full" &&
    failure.gitStorage !== undefined
  )
    return {
      title: "App Git storage is full",
      message: appGitStorageFullMessage(failure.gitStorage),
    };
  // A missing host connection names where; the App is not at fault for it.
  if (failure.reason === "not_offered" && failure.where !== undefined)
    return errorCopy.HOST_UNSUPPORTED;
  if (failure.reason === "binding_reply_invalid" && failure.where !== undefined)
    return {
      title: "Our bug",
      message: `The App's ${failure.where.binding.toLowerCase()} connection answered ${failure.where.method} with something we couldn't read${failure.where.path === "" ? "" : ` (${failure.where.path})`}. That's our bug${reference === "separate" || failure.ref === undefined ? "" : `, ref ${failure.ref}`}.`,
    };
  if (failure.reason === "binding_reply_invalid")
    return {
      title: "Our bug",
      message: `One of the App's connections returned an answer we couldn't read. That's our bug${reference === "separate" || failure.ref === undefined ? "" : `, ref ${failure.ref}`}.`,
    };
  // The App's own crash: its ref maps the report to the App's log line.
  if (failure.reason === "backend_error")
    return {
      title: "The App failed",
      message: `The App's own code failed on this request${reference === "separate" || failure.ref === undefined ? "" : ` (ref ${failure.ref})`}.`,
    };
  if (failure.reason === "unknown")
    return {
      title: "Agent unavailable",
      message: `An internal error prevented the Agent from reading its Home${reference === "separate" || failure.ref === undefined ? "" : `, ref ${failure.ref}`}.`,
    };
  // The host's own bug, never the App's: the person reads whose it is.
  if (failure.reason === "internal")
    return {
      title: "Our bug",
      message: `The App host hit a bug of its own on this request. That's our bug${reference === "separate" || failure.ref === undefined ? "" : `, ref ${failure.ref}`}.`,
    };
  const specific = Object.entries(specificCopy).find(
    ([reason]) => reason === failure.reason,
  )?.[1];
  if (specific !== undefined) return specific;
  const hostCopy = Object.entries(reasonCopy).find(
    ([reason]) => reason === failure.reason,
  )?.[1];
  if (hostCopy !== undefined) return hostCopy();
  const code = appFailureCode(failure.reason);
  return code === "SETUP_REQUIRED"
    ? {
        title: errorCopy.SETUP_REQUIRED.title,
        message: setupMessage(failure.need),
        action: "setup",
      }
    : errorCopy[code];
}
/** Decode exactly once at the page edge; malformed values become correlated internal failures. */
export function decodeFailure(input: unknown): UiFailure {
  const failure = decodedFailure(appFailureWireSchema.safeParse(input));
  const copy = describeFailure(failure);
  const hint = copy.action;
  const action =
    failure.reason === "computer_stopped"
      ? "start_computer"
      : hint === "grant"
        ? "approve"
        : hint === "billing"
          ? "add_credit"
          : hint === "setup" || hint === "reconnect"
            ? hint
            : failure.retryable
              ? "retry"
              : null;
  return {
    kind: failure.reason,
    message: copy.message,
    action,
    retryable: failure.retryable,
    ...(failure.ref !== undefined && { ref: failure.ref }),
  };
}
