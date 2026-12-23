import { RpcTarget } from "@fungi.computer/capnweb";
import * as Schema from "effect/Schema";
import * as z from "zod";
import { AppError, readAppFailure } from "./errors.js";
import { isCreditCause } from "./internal/failure-core.js";
import {
  agentList,
  agentManage,
  agentSessionRead,
  agentSessionWrite,
  agentAvatar,
  agentRename,
  agentInstructions,
  type AppAgentTransportHandle,
  type AppAgentCreateInput,
  type AppAgentAttachComputerInput,
  appAgentAttachComputerInputSchema,
  type AppAgentRenameInput,
  type AppAgentAvatarInput,
  type AppAgentInstructionsSetInput,
  appAgentSchema,
  appAgentComputerChoiceSchema,
  appAgentCreateInputSchema,
  appAgentRenameInputSchema,
  appAgentAvatarInputSchema,
  appAgentInstructionsReadInputSchema,
  appAgentInstructionsSetInputSchema,
  appAgentInstructionsSchema,
} from "./agents.js";

/** Only native addressing, authorization and response envelopes vary by host. */
export type AgentPagePort = {
  signal?: AbortSignal | undefined;
  directoryEnvelope: boolean;
  request(
    method:
      | "list"
      | "create"
      | "computers"
      | "attachComputer"
      | "rename"
      | "setAvatar"
      | "read"
      | "set",
    input?: Schema.Json,
  ): Promise<Response>;
  open(
    agentId: string | undefined,
    readOnly: boolean,
    signal?: AbortSignal,
  ): AgentPageTransport;
  onFundingRequired?: ((message: string) => void) | undefined;
};

function invalid(cause?: unknown) {
  return new AppError("Invalid Agent request", {
    code: "INVALID_ARGUMENT",
    retryable: false,
    cause,
  });
}

function decode<A>(schema: Schema.Codec<A, unknown>, input: unknown): A {
  try {
    return Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(
      input,
    );
  } catch (cause) {
    if (!(cause instanceof Schema.SchemaError)) throw cause;
    throw invalid(cause);
  }
}

type Selection = typeof appAgentInstructionsReadInputSchema.Type;
type AgentInput =
  | Selection
  | AppAgentCreateInput
  | AppAgentAttachComputerInput
  | AppAgentRenameInput
  | AppAgentAvatarInput
  | AppAgentInstructionsSetInput;
function segment(id: string) {
  if (id === "." || id === ".." || id.includes("/") || id.includes("\\"))
    throw invalid();
  return id;
}

const fundingRequired = z.strictObject({
  error: z.literal("funding_required"),
  resource: z.enum(["agents", "computers"]),
  message: z.string(),
});

/** Register a separate RPC surface per grant. No handle exposes sibling methods. */
export function createAgentPageHandle(
  id: string,
  port: AgentPagePort,
): RpcTarget {
  const open = (input: Selection) => {
    port.signal?.throwIfAborted();
    const { agentId } = decode(appAgentInstructionsReadInputSchema, input);
    return port.open(segment(agentId), id === agentSessionRead.id, port.signal);
  };
  const request = async (
    method: Parameters<AgentPagePort["request"]>[0],
    input?: AgentInput,
  ) => {
    port.signal?.throwIfAborted();
    const body =
      input === undefined
        ? undefined
        : Schema.decodeUnknownSync(Schema.Json)(input);
    const response = await port.request(method, body);
    port.signal?.throwIfAborted();
    if (response.ok) {
      const value: unknown = await response.json();
      port.signal?.throwIfAborted();
      return value;
    }
    if (method === "attachComputer") throw await readAppFailure(response);
    // Home's known Computer failures use the shared HTTP grammar. Preserve the
    // existing conflict/size responses below; generic denials keep their copy.
    if ((method === "read" || method === "set") && response.status >= 500)
      throw await readAppFailure(response);
    if (
      method === "create" &&
      response.status === 403 &&
      port.directoryEnvelope
    ) {
      const value = Schema.decodeUnknownOption(
        Schema.fromJsonString(Schema.Json),
      )(await response.text());
      const failure = fundingRequired.safeParse(
        value._tag === "Some" ? value.value : null,
      );
      if (failure.success) {
        port.onFundingRequired?.(failure.data.message);
        throw new AppError(
          "Add credit to this Team in Billing to create Agents and Computers.",
          {
            code: "INSUFFICIENT_CREDIT",
            retryable: false,
            ...(isCreditCause(failure.data.message) && {
              detail: failure.data.message,
            }),
          },
        );
      }
    }
    if (response.status === 409 && (method === "rename" || method === "set"))
      throw new AppError(
        method === "rename"
          ? "Another Agent already has that name."
          : "This file changed. Reload it and try again.",
        { code: "CONFLICT", retryable: false },
      );
    if (response.status === 413)
      throw new AppError("That file is too large to save.", {
        code: "FILE_TOO_LARGE",
        retryable: false,
      });
    throw new AppError(
      `The Agent host refused ${method} (HTTP ${String(response.status)}).`,
      {
        code:
          response.status === 401 || response.status === 403
            ? "CAPABILITY_DENIED"
            : response.status === 404
              ? "INVALID_ARGUMENT"
              : "HOST_FAILURE",
        retryable: response.status >= 500,
      },
    );
  };
  if (id === agentList.id)
    return new (class extends RpcTarget {
      async list() {
        const value = await request("list");
        const directory = Schema.Array(appAgentSchema);
        return port.directoryEnvelope
          ? decode(Schema.Struct({ agents: directory }), value).agents
          : decode(directory, value);
      }
    })();
  if (id === agentManage.id)
    return new (class extends RpcTarget {
      open(input: Selection) {
        return open(input);
      }
      async computers() {
        const value = await request("computers");
        const choices = Schema.Array(appAgentComputerChoiceSchema);
        return port.directoryEnvelope
          ? decode(Schema.Struct({ computers: choices }), value).computers
          : decode(Schema.NullOr(choices), value);
      }
      async attachComputer(input: AppAgentAttachComputerInput) {
        const selected = decode(appAgentAttachComputerInputSchema, input);
        segment(selected.agentId);
        return decode(
          appAgentComputerChoiceSchema,
          await request("attachComputer", selected),
        );
      }
      async create(input: AppAgentCreateInput) {
        const value = await request(
          "create",
          decode(appAgentCreateInputSchema, input),
        );
        return port.directoryEnvelope
          ? decode(Schema.Struct({ agent: appAgentSchema }), value).agent
          : decode(appAgentSchema, value);
      }
    })();
  if (id === agentSessionRead.id || id === agentSessionWrite.id)
    return new (class extends RpcTarget {
      open(input: Selection) {
        return open(input);
      }
      openInbox() {
        port.signal?.throwIfAborted();
        return port.open(undefined, id === agentSessionRead.id, port.signal);
      }
    })();
  if (id === agentRename.id)
    return new (class extends RpcTarget {
      async rename(input: AppAgentRenameInput) {
        const parsed = decode(appAgentRenameInputSchema, input);
        segment(parsed.agentId);
        return decode(appAgentSchema, await request("rename", parsed));
      }
    })();
  if (id === agentAvatar.id)
    return new (class extends RpcTarget {
      async setAvatar(input: AppAgentAvatarInput) {
        const parsed = decode(appAgentAvatarInputSchema, input);
        segment(parsed.agentId);
        return decode(appAgentSchema, await request("setAvatar", parsed));
      }
    })();
  if (id === agentInstructions.id) {
    return new (class extends RpcTarget {
      async read(input: Selection) {
        const parsed = decode(appAgentInstructionsReadInputSchema, input);
        segment(parsed.agentId);
        return decode(
          appAgentInstructionsSchema,
          await request("read", parsed),
        );
      }
      async set(input: AppAgentInstructionsSetInput) {
        const parsed = decode(appAgentInstructionsSetInputSchema, input);
        segment(parsed.agentId);
        return decode(appAgentInstructionsSchema, await request("set", parsed));
      }
    })();
  }
  throw invalid();
}

/** One Agent or inbox connection. Only the host port can select the native URL and credentials. */
export class AgentPageTransport
  extends RpcTarget
  implements AppAgentTransportHandle
{
  readonly #close = new AbortController();
  readonly #send: (url: URL, init: RequestInit) => Promise<Response>;
  readonly #readOnly: boolean;
  readonly #signal: AbortSignal;
  constructor(
    readOnly: boolean,
    send: (url: URL, init: RequestInit) => Promise<Response>,
    signal?: AbortSignal,
  ) {
    super();
    this.#send = send;
    this.#readOnly = readOnly;
    this.#signal = signal
      ? AbortSignal.any([signal, this.#close.signal])
      : this.#close.signal;
  }
  async fetch(input: Request): Promise<Response> {
    this.#signal.throwIfAborted();
    const request = decode(Schema.instanceOf(Request), input);
    if (this.#readOnly && request.method !== "GET")
      throw new AppError("This transport does not admit that HTTP method", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
    const headers = new Headers();
    for (const name of [
      "accept",
      "content-type",
      "last-event-id",
      "acp-connection-id",
      "acp-session-id",
    ]) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const signal = AbortSignal.any([request.signal, this.#signal]);
    const init: RequestInit = {
      method: request.method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal,
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 512 * 1024) throw invalid();
      init.body = bytes;
    }
    signal.throwIfAborted();
    return this.#send(new URL(request.url), init);
  }
  close(): Promise<void> {
    this[Symbol.dispose]();
    return Promise.resolve();
  }
  [Symbol.dispose]() {
    this.#close.abort();
  }
}
