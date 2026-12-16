import { RpcTarget } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import { AppError } from "./errors.js";
import {
  appOpenInputSchema,
  appRoleNameSchema,
  type AppOpenInput,
  type AppOpenRouting,
  type AppRoleChoice,
} from "./apps.js";

/** Host-specific admission stays outside the common input and lifetime owner. */
export type AppOpenHostOptions = Readonly<{
  /** The page mount owns this handle's lifetime. */
  signal?: AbortSignal | undefined;
  /** Recheck a changing native grant before handing an intent to the shell. */
  admit?: (signal: AbortSignal) => Promise<void>;
}>;

function decode<A>(schema: Schema.Codec<A, unknown>, input: unknown): A {
  try {
    return Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(
      input,
    );
  } catch (cause) {
    if (!(cause instanceof Schema.SchemaError)) throw cause;
    throw new AppError("Invalid App opening request", {
      code: "INVALID_ARGUMENT",
      retryable: false,
      cause,
    });
  }
}

/** Both hosts use one bounded role/intent decoder and one mount/admission fence. */
export class AppOpenHost extends RpcTarget implements AppOpenRouting {
  readonly #routing: AppOpenRouting;
  readonly #signal: AbortSignal;
  readonly #admit: AppOpenHostOptions["admit"];
  constructor(routing: AppOpenRouting, options: AppOpenHostOptions = {}) {
    super();
    this.#routing = routing;
    this.#signal = options.signal ?? new AbortController().signal;
    this.#admit = options.admit;
  }
  async #admitted(): Promise<void> {
    this.#signal.throwIfAborted();
    await this.#admit?.(this.#signal);
    this.#signal.throwIfAborted();
  }
  async open(value: AppOpenInput): Promise<void> {
    const input = decode(appOpenInputSchema, value);
    await this.#admitted();
    await this.#routing.open(input);
    this.#signal.throwIfAborted();
  }
  async role(value: string): Promise<AppRoleChoice> {
    const role = decode(appRoleNameSchema, value);
    await this.#admitted();
    const result = await this.#routing.role(role);
    this.#signal.throwIfAborted();
    return result;
  }
}
