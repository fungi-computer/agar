import {
  AppError,
  AppGitStorageFullError,
  describeAppError,
  describesAppError,
  type AppErrorCode,
  type AppErrorOptions,
} from "./internal/failure-core.js";
export {
  AppError,
  AppStorageFullError,
  AppGitStorageFullError,
  appGitStorageFullMessage,
  appErrorCodes,
  describeAppError,
} from "./internal/failure-core.js";
export type {
  AppErrorCode,
  AppErrorOptions,
  AppDeliveryPending,
  AppDeliveryRefusalReason,
  ErrorCopy,
  ErrorDescription,
} from "./internal/failure-core.js";
import * as z from "zod";
import {
  appBackendRefusalSchema,
  reportFailureAt,
  toAppError,
} from "./internal/failure-core.js";
import { statedHttpFailure } from "./internal/failure-codec.js";
import {
  mediaProviderDetailMax,
  mediaProviderDiagnosticSchema,
  mediaProviderErrorCategorySchema,
  appMediaProviderDiagnosticSchema,
} from "./internal/media-diagnostic.js";

export { mediaProviderDetailMax, appMediaProviderDiagnosticSchema };

/** Why a provider call failed, in the closed set Prints can explain. */
export type MediaProviderReason =
  | "credits_exhausted"
  | "content_refused"
  | "reference_refused"
  | "reference_has_real_person"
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
  return mediaProviderDiagnosticSchema.parse(input) satisfies [
    MediaProviderDiagnostic,
  ] extends [z.output<typeof mediaProviderDiagnosticSchema>]
    ? MediaProviderDiagnostic
    : never;
}

/**
 * Documentable wire projection of the canonical diagnostic grammar.
 * Its owner supplies the native Zod dialect so output declarations remain
 * documentable without transforms, coercions or an unchecked type assertion.
 */
export const mediaProviderDiagnosticWireSchema: z.ZodType<MediaProviderDiagnostic> =
  mediaProviderDiagnosticSchema;

/** Decode an ordinary Error name without retaining arbitrary upstream text. */
export function decodeMediaProviderErrorCategory(
  input: string | undefined,
): Exclude<
  MediaProviderDiagnostic["category"],
  "result_download" | "media_service"
> {
  const parsed = mediaProviderErrorCategorySchema.safeParse(input);
  return parsed.success ? parsed.data : "Error";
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
export function failureCause(
  cause: unknown,
  reference: "inline" | "separate" = "inline",
): string {
  const stated = describesAppError(cause)
    ? describeAppError(cause, undefined, reference).message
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
  return describesAppError(cause)
    ? failureCause(cause)
    : "the host returned an error it did not describe";
}

/**
 * The closed code each reason in a backend refusal travels under: the code
 * callers already branch on. The reason words the copy.
 */
const backendReasonCode = {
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
  read_only: "HOST_FAILURE",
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
} as const satisfies Readonly<
  Record<z.output<typeof appBackendRefusalSchema>["reason"], AppErrorCode>
>;

/**
 * The failure a non-ok App backend response states. A host body naming a closed
 * reason (and its log ref) becomes an `AppError` carrying both, so
 * `describeAppError` words the real cause; a body that names none is our
 * bug, sealed as `internal` with a fresh, reported ref. The one place a response turns into an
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
  const { status } = response;
  const retryable = status >= 500;
  const stated = appBackendRefusalSchema.safeParse(body);
  // A host's own failure (a crashed request) states its reason and the ref
  // it already logged.
  const coded = stated.success ? null : statedHttpFailure(body);
  if (coded !== null) return toAppError(coded);
  // Every host failure states its reason; one that does not is our bug,
  // reported here once under the reference the person sees.
  if (!stated.success)
    return toAppError(
      reportFailureAt(
        null,
        new Error(
          `App backend answered HTTP ${String(status)} without a stated reason`,
        ),
        "app.http",
      ),
    );
  const { reason, ref, where, gitStorage, approval } = stated.data;
  if (reason === "free_storage_full" && gitStorage !== undefined)
    return new AppGitStorageFullError(gitStorage);
  const options: AppErrorOptions = {
    code: backendReasonCode[reason],
    // A timeout's outcome is unknown, so never invite a blind retry.
    retryable:
      reason === "approval_required" ||
      reason === "read_only" ||
      reason === "not_offered" ||
      reason === "timed_out" ||
      reason === "free_storage_full"
        ? false
        : retryable,
    reason,
    ...(approval !== undefined && { approval }),
  };
  const detailed: AppErrorOptions =
    ref === undefined ? options : { ...options, ref };
  return new AppError(
    `The App backend failed: ${reason}`,
    where === undefined ? detailed : { ...detailed, where },
  );
}
