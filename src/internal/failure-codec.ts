import * as z from "zod";
import { appBodyLimitHeaders } from "./app-body-limit.js";
import { encodeRpcFailure, decodeRpcFailure } from "./failure-rpc.js";
import {
  appFailureWireSchema,
  fromData,
  toAppError,
  reportFailureAt,
  describeFailure,
  seal,
  type AppFailureReason,
  type AppFailureWire,
} from "./failure-core.js";

const httpSchema = /* @__PURE__ */ z.lazy(() => {
  const httpCopy = { error: z.string().min(1).max(512) };
  const [normal, internal] = appFailureWireSchema.unwrap().options;
  return z.union([
    normal.unwrap().extend(httpCopy),
    internal.unwrap().extend(httpCopy),
  ]);
});
const failureStatuses = {
  unavailable: 503,
  command_access: 503,
  authority_error: 503,
  exec_isolation_required: 503,
  execution_not_admitted: 403,
  artifact_unavailable: 503,
  disabled: 503,
  timed_out: 504,
  shell_silent: 504,
  terminal_connection_timeout: 504,
  permission_changed: 403,
  read_only: 502,
  binding_reply_invalid: 500,
  backend_error: 502,
  free_storage_full: 507,
  cancelled: 499,
  restoring: 503,
  starting: 503,
  capacity: 503,
  permissions_updating: 503,
  git_unavailable: 503,
  database_unavailable: 503,
  request_too_large: 413,
  not_offered: 501,
  host_unsupported: 503,
  internal: 500,
  invalid_principal: 403,
  wrong_team: 404,
  unknown: 503,
  connection_lost: 503,
  timeout: 503,
  refused: 503,
  denied: 403,
  lease_expired: 409,

  actor_not_allowed: 403,
  suspended: 403,
  app_rail_unconfigured: 503,
  app_call_target_unavailable: 409,
  app_repositories_unfilled: 409,
  app_store_unfilled: 409,
  app_call_target_ambiguous: 409,
  app_hand_off_refused: 409,
  app_configuration_failed: 503,
  capability_denied: 403,
  command_not_declared: 400,
  conflict: 409,
  daily_limit_reached: 402,
  delivery_pending: 503,
  delivery_refused: 503,
  desktop_observation_limit_reached: 503,
  disconnected: 503,
  file_exists: 409,
  file_not_found: 404,
  file_read_only: 409,
  file_too_large: 413,
  identity: 503,
  insufficient_credit: 402,
  invalid_argument: 400,
  media_provider_failure: 503,
  media_provider_failure_uncharged: 503,
  method_refused: 400,
  protocol: 503,
  safety_filter_refused: 503,
  selection_changed: 409,
  setup_required: 503,
  billing_access_denied: 403,
  computer_busy: 409,
  computer_unresponsive: 503,
  computer_storage_full: 507,
  computer_machine_unreachable: 503,
  computer_save_failed: 503,
  computer_stop_failed: 503,
  computer_refused: 503,
  process_request_id_required: 400,
  approval_required: 403,
  binding_not_granted: 403,
  binding_unavailable: 501,
  computer_stopped: 409,
  computer_starting: 503,
  unfunded_capacity_full: 503,
  not_found: 404,
  media_paused: 503,
  games_paused: 403,
  bazaar_listing_unavailable: 404,
  bazaar_listing_changed: 409,
  bazaar_subscription_exists: 409,
  bazaar_checkout_open: 409,
  bazaar_checkout_unconfirmed: 503,
  bazaar_payment_checking: 409,
  bazaar_seller_not_ready: 409,
  bazaar_payment_unavailable: 503,
  bazaar_payouts_unavailable: 503,
  bazaar_owner_required: 403,
  media_composition_unavailable: 503,
  media_format_mismatch: 503,
  media_permission_unchecked: 503,
  media_save_failed: 503,
  media_estimate_failed: 503,
  media_spending_unchecked: 503,
  media_spending_unrecorded: 503,
  media_billing_unavailable: 503,
  media_output_unusable: 503,
  media_output_uncharged: 503,
  media_refused_uncharged: 400,
  media_refused_maybe_charged: 400,
  media_output_unretained: 503,
  media_operation_unresolved: 503,
  media_in_progress: 409,
  media_interrupted: 503,
} as const satisfies Record<AppFailureReason, number>;

/**
 * The failure an HTTP body states, already reported by the host that wrote
 * it; null when the body states none. Its copy is derived locally from the
 * reason: remote prose is never trusted.
 */
export function statedHttpFailure(body: unknown): AppFailureWire | null {
  const parsed = httpSchema.safeParse(body);
  if (!parsed.success) return null;
  const { error: publicCopy, ...failure } = parsed.data;
  void publicCopy;
  return failure;
}

/** One owner for data, HTTP, bounded RPC messages and first-boundary correlation. */
export const AppFailureCodec = {
  /** Validate a failure before passing its data to another owner. */
  toData: (failure: AppFailureWire): AppFailureWire =>
    appFailureWireSchema.parse(failure),
  /** Decode untrusted failure data with the shared wire grammar. */
  fromData,
  /** The failure a parsed HTTP body states; null when it states none. */
  stated: statedHttpFailure,
  /** Restore the thrown AppError a decoded failure describes. */
  toAppError,
  /** Encode an App-statable failure in the bounded RPC error message. */
  toRpcError: encodeRpcFailure,
  /** Decode an App-statable failure; never a host-owned reason. */
  fromRpcError: decodeRpcFailure,
  /** Encode the public HTTP failure and its reason-specific status. */
  toResponse(failure: AppFailureWire): Response {
    const value = appFailureWireSchema.parse(failure);
    const publicFailure =
      value.reason === "wrong_team"
        ? { reason: "not_found" as const, retryable: false }
        : value;
    // A stage names our internals, and a reference is public only once a
    // boundary has reported it: neither crosses to the caller otherwise.
    const { stage, ref, ...shown } = publicFailure;
    const body = stage == null || ref === undefined ? shown : { ...shown, ref };
    return Response.json(
      { ...body, error: describeFailure(body).message },
      {
        status: failureStatuses[publicFailure.reason],
        ...(publicFailure.reason === "request_too_large" && {
          headers: appBodyLimitHeaders(),
        }),
      },
    );
  },
  /** Decode an HTTP failure, sealing malformed replies as internal failures. */
  async fromResponse(response: Response): Promise<AppFailureWire> {
    try {
      const body: unknown = await response.json();
      return (
        statedHttpFailure(body) ??
        reportFailureAt(null, httpSchema.safeParse(body).error, "failure.http")
      );
    } catch (cause) {
      return reportFailureAt(null, cause, "failure.http");
    }
  },
  /** Seal an unknown cause into the shared failure contract. */
  seal,
};
