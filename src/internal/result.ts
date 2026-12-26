import type * as Schema from "effect/Schema";
import { AppError } from "../errors.js";
import { appErrorData, type AppFailureWire } from "../failure.js";
import { toAppError } from "./failure-core.js";
import { disposeRpcValue } from "./rpc-disposal.js";

/** A decoded RPC success value or the host’s bounded typed error data. */
export type RpcResult<T> =
  | { readonly error: AppFailureWire; readonly ok: false }
  | { readonly ok: true; readonly value: T };

/** Wrap a successful operation value for transport across the App boundary. */
export const rpcSuccess = <T>(value: T): RpcResult<T> => ({ ok: true, value });

/** Convert an operation failure to the bounded App error envelope. */
export const rpcFailure = <T = never>(cause: unknown): RpcResult<T> => ({
  error: appErrorData(cause),
  ok: false,
});

/**
 * Decodes one ordinary RPC response and releases its Cap'n Web result owner.
 * The bootstrap response is intentionally not passed here: it owns the live
 * capability handles retained by the published app root.
 */
export async function callRpc<T>(
  operation: PromiseLike<unknown>,
  parse: ReturnType<
    typeof Schema.decodeUnknownSync<Schema.Decoder<RpcResult<T>>>
  >,
): Promise<T> {
  let result: unknown;
  try {
    result = await operation;
    return unwrapRpcResult(parse(result));
  } catch (cause) {
    disposeRpcValue(cause);
    if (cause instanceof AppError) throw cause;
    throw new AppError("The remote operation failed", {
      cause,
      code: "HOST_FAILURE",
      retryable: true,
    });
  } finally {
    if (result !== operation) disposeRpcValue(result);
  }
}

/**
 * Callers must first decode an unknown transport envelope with an
 * operation-specific schema. This function only exposes that trusted result.
 */
export function unwrapRpcResult<T>(result: RpcResult<T>): T {
  if (result.ok) return result.value;
  throw toAppError(result.error);
}
