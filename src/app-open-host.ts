import { RpcTarget } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { agentOpenOrigin } from "./internal/app-open-request.js";
import { AppError } from "./errors.js";
import {
  appOpenInputSchema,
  appRoleNameSchema,
  type AppOpenInput,
  type AppOpenCapability,
  type AppOpenDestination,
  type AppOpenPresentation,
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

const presentationSchema = appOpenInputSchema.mapMembers(
  Tuple.map(Schema.fieldsAssign({ origin: agentOpenOrigin })),
);

/** Host-only routing and the common mount/admission fence; never grant this to an App. */
export class AppOpenController implements AppOpenRouting {
  readonly #routing: AppOpenDestination;
  readonly #signal: AbortSignal;
  readonly #admit: AppOpenHostOptions["admit"];
  constructor(routing: AppOpenDestination, options: AppOpenHostOptions = {}) {
    this.#routing = routing;
    this.#signal = options.signal ?? new AbortController().signal;
    this.#admit = options.admit;
  }
  async #admitted(): Promise<void> {
    this.#signal.throwIfAborted();
    await this.#admit?.(this.#signal);
    this.#signal.throwIfAborted();
  }
  async open(value: AppOpenPresentation): Promise<void> {
    const input = decode(presentationSchema, value);
    await this.#admitted();
    // Only an Agent's command marks its request; the rest are the person's.
    await this.#routing.open({ ...input, askedBy: input.origin ?? "person" });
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

/** App RPC door: strict App input is decoded before reaching host-only routing. */
export class AppOpenHost extends RpcTarget implements AppOpenCapability {
  readonly #controller: AppOpenController;
  constructor(routing: AppOpenDestination, options: AppOpenHostOptions = {}) {
    super();
    this.#controller = new AppOpenController(routing, options);
  }
  async open(value: AppOpenInput): Promise<void> {
    await this.#controller.open(decode(appOpenInputSchema, value));
  }
  role(value: string): Promise<AppRoleChoice> {
    return this.#controller.role(value);
  }
}
