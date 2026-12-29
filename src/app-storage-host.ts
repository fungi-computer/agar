import { RpcTarget } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import { AppError } from "./errors.js";
import { reportCatchFailure } from "./failure.js";
import {
  appStorageKeyNameSchema,
  appStorageWriteSchema,
  appStorageResetSchema,
  appStorageClaimSchema,
  appStorageReadResultSchema,
  appStorageMutationResultSchema,
  appStorageClaimResultSchema,
  type AppStorageWire,
  type AppStorageEventHandle,
  type AppStorageWrite,
  type AppStorageReset,
  type AppStorageClaim,
  type AppStorageClaimed,
  type AppStorageResult,
  type ResolvedAppStorage,
} from "./storage.js";

/** An App storage operation after its shared input decoder; identity belongs to the host port. */
export type AppStorageRequest =
  | Readonly<{ operation: "read"; key: string }>
  | Readonly<{ operation: "events"; key: string }>
  | Readonly<{ operation: "write"; input: AppStorageWrite }>
  | Readonly<{ operation: "reset"; input: AppStorageReset }>
  | Readonly<{ operation: "claim"; input: AppStorageClaim }>;
/** A host's admitted native HTTP or shared-event-stream operation. */
export type AppStorageRequestPort = (
  request: AppStorageRequest,
  options: Readonly<{
    signal: AbortSignal;
    cache: "no-store";
    credentials: "same-origin";
    /** A small write outlives a closing page; pass it to the native request. */
    keepalive: boolean;
  }>,
) => Promise<Response>;
const unavailable = { kind: "rejected", code: "unavailable" } as const;
const invalid = { kind: "rejected", code: "invalid" } as const;
const strict = { onExcessProperty: "error" } as const;
const isSelectionRefusal = Schema.is(
  Schema.Struct({ reason: Schema.Literal("selection_changed") }),
);
// A read carries the resolved value plus both 64 KiB layers. Allow four
// maximum-sized values and metadata; this is a private response safety ceiling.
const maximumResponseBytes = 4 * 65_536 + 4096;
/** A browser refuses a page's keepalive requests past 64 KiB together. */
const keepaliveBytes = 16_384;
const outlivesPage = (request: AppStorageRequest): boolean =>
  request.operation === "write" &&
  new TextEncoder().encode(JSON.stringify(request.input)).byteLength <=
    keepaliveBytes;
const eventRequestSchema = Schema.Struct({
  url: Schema.Literal("https://app-storage.fungi.invalid/events"),
  method: Schema.Literal("GET"),
});
function current(signal: AbortSignal): void {
  if (signal.aborted)
    throw new AppError("App storage was cancelled", {
      code: "CANCELLED",
      retryable: false,
      cause: signal.reason,
    });
}

/** One owner for storage input, response grammar, typed failures and mount lifetime on both hosts. */
export class AppStorageHost
  extends RpcTarget
  implements AppStorageWire, Disposable
{
  readonly #request: AppStorageRequestPort;
  readonly #controller = new AbortController();
  readonly #mount: AbortSignal | undefined;
  readonly #abort = () => {
    this.#controller.abort(this.#mount?.reason);
  };
  constructor(request: AppStorageRequestPort, mount?: AbortSignal) {
    super();
    this.#request = request;
    this.#mount = mount;
    mount?.addEventListener("abort", this.#abort, { once: true });
    if (mount?.aborted) this.#abort();
  }
  async #send(
    request: AppStorageRequest,
    signal = this.#controller.signal,
  ): Promise<Response> {
    current(signal);
    try {
      const response = await this.#request(request, {
        signal,
        cache: "no-store",
        credentials: "same-origin",
        keepalive: outlivesPage(request),
      });
      current(signal);
      return response;
    } catch (cause) {
      current(signal);
      if (cause instanceof AppError) throw cause;
      throw new AppError("App storage request failed", {
        code: "HOST_FAILURE",
        retryable: true,
        cause,
      });
    }
  }
  async #call<A>(
    request: AppStorageRequest,
    schema: Schema.Codec<AppStorageResult<A>, unknown>,
  ): Promise<AppStorageResult<A>> {
    const signal = this.#controller.signal;
    const response = await this.#send(request);
    try {
      if (
        !response.headers.get("content-type")?.startsWith("application/json")
      ) {
        const cause = new TypeError("App storage returned a non-JSON response");
        await response.body?.cancel(cause);
        throw cause;
      }
      let bytes = 0;
      const body = response.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > maximumResponseBytes)
              throw new RangeError(
                `App storage response exceeded ${String(maximumResponseBytes)} bytes`,
              );
            controller.enqueue(chunk);
          },
        }),
        { signal },
      );
      const value: unknown = await new Response(body ?? null).json();
      current(signal);
      // The host's page is behind its Team: the App can tell this from a fault.
      if (response.status === 409 && isSelectionRefusal(value))
        throw new AppError("The App selection changed", {
          code: "SELECTION_CHANGED",
          retryable: false,
        });
      const decoded = Schema.decodeUnknownSync(schema, strict)(value);
      if (!response.ok && decoded.kind !== "rejected")
        throw new AppError("The storage host returned an invalid refusal", {
          code: "PROTOCOL",
          retryable: false,
          cause: new TypeError(
            `App storage returned an accepted result on HTTP ${String(response.status)}`,
          ),
        });
      return decoded;
    } catch (cause) {
      current(signal);
      if (cause instanceof AppError) throw cause;
      const denied = response.status === 401 || response.status === 403;
      throw new AppError(
        response.ok
          ? "The storage host returned an invalid response"
          : `App storage ${denied ? "access was denied" : "request failed"} (HTTP ${String(response.status)})`,
        {
          code: response.ok
            ? "PROTOCOL"
            : denied
              ? "CAPABILITY_DENIED"
              : "HOST_FAILURE",
          retryable: !response.ok && response.status >= 500,
          cause,
        },
      );
    }
  }
  /** Read one key without allowing the App to supply an identity or native route. */
  read(raw: string): Promise<AppStorageResult<ResolvedAppStorage>> {
    const key = Schema.decodeUnknownResult(appStorageKeyNameSchema)(raw);
    return key._tag === "Failure"
      ? Promise.resolve(invalid)
      : this.#call(
          { operation: "read", key: key.success },
          appStorageReadResultSchema,
        );
  }
  /** Write one decoded layer; native CAS and quota refusals remain typed data. */
  write(raw: AppStorageWrite): Promise<AppStorageResult<{ revision: number }>> {
    const input = Schema.decodeUnknownResult(
      appStorageWriteSchema,
      strict,
    )(raw);
    return input._tag === "Failure"
      ? Promise.resolve(invalid)
      : this.#call(
          { operation: "write", input: input.success },
          appStorageMutationResultSchema,
        );
  }
  /** Reset one layer at its expected revision. */
  reset(raw: AppStorageReset): Promise<AppStorageResult<{ revision: number }>> {
    const input = Schema.decodeUnknownResult(
      appStorageResetSchema,
      strict,
    )(raw);
    return input._tag === "Failure"
      ? Promise.resolve(invalid)
      : this.#call(
          { operation: "reset", input: input.success },
          appStorageMutationResultSchema,
        );
  }
  /** Claim an absent layer through the host's atomic storage owner. */
  claim(raw: AppStorageClaim): Promise<AppStorageResult<AppStorageClaimed>> {
    const input = Schema.decodeUnknownResult(
      appStorageClaimSchema,
      strict,
    )(raw);
    return input._tag === "Failure"
      ? Promise.resolve(invalid)
      : this.#call(
          { operation: "claim", input: input.success },
          appStorageClaimResultSchema,
        );
  }
  /** Issue a mount-bound event resource; invalid keys never reach a host port. */
  openEvents(raw: string): Promise<AppStorageEventHandle> {
    const key = Schema.decodeUnknownResult(appStorageKeyNameSchema)(raw);
    return Promise.resolve(
      new AppStorageEvents(
        key._tag === "Failure"
          ? () => Promise.resolve(Response.json(invalid, { status: 400 }))
          : (signal) =>
              this.#send({ operation: "events", key: key.success }, signal),
        this.#controller.signal,
      ),
    );
  }
  /** Release the handle's in-flight requests and event resources. */
  [Symbol.dispose](): void {
    this.#abort();
    this.#mount?.removeEventListener("abort", this.#abort);
  }
}
class AppStorageEvents extends RpcTarget implements AppStorageEventHandle {
  readonly #controller = new AbortController();
  readonly #open: (signal: AbortSignal) => Promise<Response>;
  readonly #mount: AbortSignal;
  constructor(
    open: (signal: AbortSignal) => Promise<Response>,
    mount: AbortSignal,
  ) {
    super();
    this.#open = open;
    this.#mount = mount;
  }
  async fetch(raw: Request): Promise<Response> {
    try {
      const request = Schema.decodeUnknownSync(Schema.instanceOf(Request))(raw);
      Schema.decodeUnknownSync(eventRequestSchema)({
        url: request.url,
        method: request.method,
      });
    } catch (cause) {
      throw new AppError("App storage event request is invalid", {
        code: "INVALID_ARGUMENT",
        retryable: false,
        cause,
      });
    }
    const signal = AbortSignal.any([
      this.#mount,
      this.#controller.signal,
      raw.signal,
    ]);
    current(signal);
    // A port that fails (the selection changed, the host is down) answers with
    // the typed refusal the client turns into the watch's failure; a bare
    // rejection would only make the event stream reconnect forever.
    const response = await this.#open(signal).catch((cause: unknown) => {
      current(signal);
      reportCatchFailure("storage.events.open", cause);
      return Response.json(unavailable, { status: 503 });
    });
    current(signal);
    // Native stream cancellation owns release even when a host's in-process
    // or completed HTTP request no longer observes the request's signal.
    return response.body === null
      ? response
      : new Response(
          response.body.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>(),
            { signal },
          ),
          response,
        );
  }
  close(): Promise<void> {
    this[Symbol.dispose]();
    return Promise.resolve();
  }
  [Symbol.dispose](): void {
    this.#controller.abort();
  }
}
