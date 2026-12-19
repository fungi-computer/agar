import type { appBackend, appMethods } from "./backend.js";
import { RpcTarget } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import { appApiMethodNameSchema } from "@fungi.computer/puffball/app";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import { parseJsonValue } from "@fungi.computer/whistle/wire";
import { AppError, NetworkRequestError, readAppFailure } from "./errors.js";

export type AppMethodTarget =
  { url: string | URL } | { early: WhistleJsonValue };
export type AppInvocationOptions = {
  signal?: AbortSignal | undefined;
  refusal?: (response: Response) => Promise<void>;
  onFailure?: ((cause: unknown) => void) | undefined;
  /** Refresh the host's selection after a 409 refusal; true permits one replay. */
  onSelectionChanged?: (() => Promise<boolean>) | undefined;
};

export type AppBackendHostOptions = AppInvocationOptions & {
  resolve: (signal: AbortSignal) => Promise<string | URL> | string | URL;
};
export type AppMethodsHostOptions = AppInvocationOptions & {
  resolve: (
    method: string,
    input: string,
    signal: AbortSignal,
  ) => Promise<AppMethodTarget> | AppMethodTarget;
};

async function invoke(
  resolve: () => Promise<AppMethodTarget> | AppMethodTarget,
  body: string,
  kind: "backend" | "method",
  options: AppInvocationOptions,
  signal: AbortSignal,
  retried = false,
): Promise<WhistleJsonValue> {
  signal.throwIfAborted();
  const target = await resolve();
  signal.throwIfAborted();
  if ("early" in target) return target.early;
  const response = await fetch(target.url, {
    method: kind === "backend" ? "PUT" : "POST",
    headers: {
      "Content-Type": kind === "backend" ? "text/plain" : "application/json",
    },
    body,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  }).catch((cause: unknown) => {
    if (kind === "method" && cause instanceof TypeError)
      throw new NetworkRequestError({ cause });
    throw cause;
  });
  signal.throwIfAborted();
  if (!response.ok) {
    try {
      await options.refusal?.(response);
      if (response.status === 401 || response.status === 403)
        throw new AppError("App permission was denied", {
          code: "CAPABILITY_DENIED",
          retryable: false,
        });
      throw await readAppFailure(response);
    } catch (cause) {
      if (
        response.status === 409 &&
        cause instanceof AppError &&
        cause.code === "SELECTION_CHANGED" &&
        !retried &&
        (await options.onSelectionChanged?.())
      )
        return invoke(resolve, body, kind, options, signal, true);
      throw cause;
    }
  }
  const result = parseJsonValue(await response.json());
  signal.throwIfAborted();
  return result;
}

/** One App selection at a time. The host resolves its current native route before each call. */
export class AppBackendHost
  extends RpcTarget
  implements ReturnType<typeof appBackend.schema.parse>
{
  readonly #options: AppBackendHostOptions;
  readonly #signal: AbortSignal;
  constructor(options: AppBackendHostOptions) {
    super();
    this.#options = options;
    this.#signal = options.signal ?? new AbortController().signal;
  }
  async request(input: string): Promise<WhistleJsonValue> {
    this.#signal.throwIfAborted();
    const body = Schema.decodeUnknownSync(Schema.String)(input);
    return invoke(
      async () => ({ url: await this.#options.resolve(this.#signal) }),
      body,
      "backend",
      this.#options,
      this.#signal,
    ).catch((cause: unknown) => {
      this.#options.onFailure?.(cause);
      throw cause;
    });
  }
}

/** Methods have their own RPC surface. A native early answer belongs to this exact selection and input. */
export class AppMethodsHost
  extends RpcTarget
  implements ReturnType<typeof appMethods.schema.parse>
{
  readonly #options: AppMethodsHostOptions;
  readonly #signal: AbortSignal;
  constructor(options: AppMethodsHostOptions) {
    super();
    this.#options = options;
    this.#signal = options.signal ?? new AbortController().signal;
  }
  async call(method: string, input: string): Promise<WhistleJsonValue> {
    this.#signal.throwIfAborted();
    const name = Schema.decodeUnknownSync(appApiMethodNameSchema)(method);
    const body = Schema.decodeUnknownSync(Schema.String)(input);
    return invoke(
      () => this.#options.resolve(name, body, this.#signal),
      body,
      "method",
      this.#options,
      this.#signal,
    ).catch((cause: unknown) => {
      this.#options.onFailure?.(cause);
      throw cause;
    });
  }
}

export {
  AppStorageHost,
  type AppStorageRequest,
  type AppStorageRequestPort,
} from "./app-storage-host.js";
