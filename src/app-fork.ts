import { defineIdFamily } from "@fungi.computer/cairn/id";
import { RpcTarget } from "@fungi.computer/capnweb";
import { restoringAppError } from "./internal/app-error-restore.js";
import * as z from "zod";
import * as Schema from "effect/Schema";
import {
  appSourceForkResultSchema,
  appSourceForkRefusals,
  isAppSourceForkRefusal,
  type AppSourceForkRefusal,
} from "@fungi.computer/puffball/publisher";
import { AppError, failureCause } from "./errors.js";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
  rpcMethodWith,
} from "./internal/rpc-contract.js";
import type { AppOpenInput } from "./apps.js";

/** Cairn owns the browser request identities shared by every installed App fork entry point. */
export const appForkRequestIds = defineIdFamily({
  family: "app-fork-browser-request",
  version: 1,
  kinds: { request: { prefix: "request" } },
});

/** A member's source-fork request; retrying retains the same request identity. */
export const appForkRequestSchema = z.strictObject({
  platformAppId: z.string().min(1).max(128),
  requestId: z.string().min(1).max(63),
});
/** Validated member request, including the identity retained across retries. */
export type AppForkRequest = z.output<typeof appForkRequestSchema>;

/** The source owner returns the new App and its editable repository. */
export const appForkReceiptSchema = z.strictObject({
  appId: z.string().min(1).max(128),
  repository: z.string().min(1).max(1_024),
});
/** The committed private App and the source repository the member can edit. */
export type AppForkReceipt = z.output<typeof appForkReceiptSchema>;

/** The installed Apps this member may copy now, as the source owner answers. */
export const forkableAppsSchema = z.strictObject({
  appIds: z.array(z.string().min(1).max(128)).readonly(),
});

/** What a host offers for copying installed Apps as the signed-in member. */
export type AppForkPort = Readonly<{
  /** Ask the host source owner for this member's copy. */
  fork(input: AppForkRequest): Promise<AppForkReceipt>;
  /** Installed Apps whose maker shares the source with this member; offer Fork only for these. */
  forkable(): Promise<readonly string[]>;
}>;

/** One source request owns its retry identity, receipt and caller completion. */
export function createAppForkRequest(options: {
  appId: string;
  /** Allocate the identity for one new source request. */
  requestId(): string;
  /** Ask the host source owner for this member's copy. */
  fork(input: AppForkRequest): Promise<AppForkReceipt>;
  /** Finish the caller handoff; retrying it reuses this committed receipt. */
  complete(receipt: AppForkReceipt): Promise<void>;
}): () => Promise<AppForkReceipt> {
  const appId = z.string().min(1).max(128).parse(options.appId);
  let requestId: string | undefined;
  let receipt: AppForkReceipt | undefined;
  let pending: Promise<AppForkReceipt> | undefined;
  return () => {
    if (pending) return pending;
    pending = (async () => {
      const id = (requestId ??= options.requestId());
      receipt ??= appForkReceiptSchema.parse(
        await restoringAppError(() =>
          options.fork({ platformAppId: appId, requestId: id }),
        ),
      );
      await options.complete(receipt);
      const completed = receipt;
      requestId = undefined;
      receipt = undefined;
      return completed;
    })()
      .catch((cause: unknown) => {
        const failure = restoredForkError(cause) ?? cause;
        if (
          receipt === undefined &&
          (failure instanceof AppError ||
            failure instanceof AppForkError ||
            failure instanceof AppForkActionError) &&
          !failure.retryable
        )
          requestId = undefined;
        throw failure;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

/** Customize one fork through uncertain replies and a failed Grove handoff. */
export function createAppForkAction(options: {
  appId: string;
  name: string;
  /** Allocate the identity for one new source request. */
  requestId(): string;
  /** Ask the host source owner for this member's copy. */
  fork(input: AppForkRequest): Promise<AppForkReceipt>;
  /** Open the unsent customization draft through the host's ordinary App door. */
  open(input: AppOpenInput): Promise<void>;
}): () => Promise<AppForkReceipt> {
  const name = z.string().min(1).max(256).parse(options.name);
  return createAppForkRequest({
    ...options,
    complete: async (receipt) => {
      try {
        await options.open({
          role: "inbox",
          intent: {
            kind: "compose",
            text: `Help me customize my fork of ${name}. The fork is already created: App ${receipt.appId}, repository ${receipt.repository}. Work on this fork; do not create another copy.`,
          },
        });
      } catch (cause) {
        throw new AppForkActionError(
          "handoff_failed",
          `The fork was created. Grove could not open: ${failureCause(cause)}. Choose Fork to open this same copy.`,
          { retryable: true, cause },
        );
      }
    },
  });
}

/** A success reply may have been lost or damaged after the copy committed. */
export function invalidAppForkResponse(cause: unknown): AppForkActionError {
  return new AppForkActionError(
    "reply_invalid",
    "The fork response was invalid. Retry the same request.",
    { retryable: true, cause },
  );
}

/** Both hosts retain the source owner's refusal policy and transport retry truth. */
export function appForkHttpError(input: {
  status: number;
  message: string;
  code: string | undefined;
  cause: unknown;
}): AppForkError | AppForkActionError {
  if (input.code !== undefined && isAppSourceForkRefusal(input.code))
    return new AppForkError(input.code, input.message, { cause: input.cause });
  return new AppForkActionError("request_failed", input.message, {
    retryable:
      input.status === 408 || input.status === 429 || input.status >= 500,
    cause: input.cause,
  });
}

/** Decode the source owner's closed refusal and keep its reason and retry policy. */
export function readAppForkResult(raw: unknown): AppForkReceipt {
  const parsed = Schema.decodeUnknownResult(appSourceForkResultSchema)(raw);
  if (parsed._tag === "Failure") throw invalidAppForkResponse(parsed.failure);
  const result = parsed.success;
  if (result.kind === "refused")
    throw new AppForkError(result.code, result.message, { cause: result });
  return appForkReceiptSchema.parse({
    appId: result.appId,
    repository: result.repository,
  });
}

/** Fork installed source as the current member; the source owner rechecks membership and sharing. */
export const appsFork: CapabilityContract<AppForkPort> = defineCapability(
  "apps.fork",
  1,
  z
    .lazy(() =>
      rpcHandleSchema({
        fork: rpcMethodWith(rpcDataSchema(appForkReceiptSchema), [
          appForkRequestSchema,
        ]),
        forkable: rpcMethod(rpcDataSchema(forkableAppsSchema.shape.appIds)),
      }),
    )
    .transform((handle) => ({
      fork: async (input: AppForkRequest) => {
        try {
          return await restoringAppError(() => handle.fork(input));
        } catch (cause) {
          throw restoredForkError(cause) ?? cause;
        }
      },
      forkable: () => restoringAppError(() => handle.forkable()),
    })),
);

/** A browser fork step failed; source refusals retain their separate closed codes. */
export class AppForkActionError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code:
      "request_failed" | "reply_invalid" | "handoff_failed" | "refresh_failed",
    message: string,
    options: ErrorOptions & { retryable: boolean },
  ) {
    super(message, options);
    this.name = "AppForkActionError";
    this.retryable = options.retryable;
  }
}

/** The source owner's closed refusal, retaining its plain message across the browser bridge. */
export class AppForkError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code: AppSourceForkRefusal,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AppForkError";
    this.retryable =
      code !== "publisher_missing" && appSourceForkRefusals[code].status >= 500;
  }
}

/** The shell and host can carry separate SDK bundles, as can an RPC error. */
function restoredForkError(
  cause: unknown,
): AppForkError | AppForkActionError | undefined {
  if (cause instanceof AppForkError || cause instanceof AppForkActionError)
    return cause;
  const action = Schema.decodeUnknownOption(
    Schema.Struct({
      code: Schema.Literals([
        "request_failed",
        "reply_invalid",
        "handoff_failed",
        "refresh_failed",
      ]),
      message: Schema.String,
      retryable: Schema.Boolean,
    }),
  )(cause);
  if (action._tag === "Some")
    return new AppForkActionError(action.value.code, action.value.message, {
      retryable: action.value.retryable,
      cause,
    });
  const stated = Schema.decodeUnknownOption(
    Schema.Struct({
      code: Schema.String,
      message: Schema.String,
    }),
  )(cause);
  return stated._tag === "Some" && isAppSourceForkRefusal(stated.value.code)
    ? new AppForkError(stated.value.code, stated.value.message, { cause })
    : undefined;
}

/** The shared browser fork door validates input and re-admits the current App before calling its host owner. */
export class AppForkHost extends RpcTarget {
  readonly #port: AppForkPort;
  readonly #canFork: () => Promise<boolean>;
  constructor(port: AppForkPort, canFork: () => Promise<boolean>) {
    super();
    this.#port = port;
    this.#canFork = canFork;
  }
  async #admit() {
    if (!(await this.#canFork()))
      throw new AppError("This App no longer has permission to fork Apps.", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
  }
  /** Validate and re-admit a request before reaching the host source owner. */
  async fork(raw: AppForkRequest): Promise<AppForkReceipt> {
    const input = appForkRequestSchema.parse(raw);
    await this.#admit();
    return appForkReceiptSchema.parse(await this.#port.fork(input));
  }
  /** Name the installed Apps this member may copy, after the same admission. */
  async forkable(): Promise<readonly string[]> {
    await this.#admit();
    return forkableAppsSchema.shape.appIds.parse(await this.#port.forkable());
  }
}

const hostForkFailureSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
  code: z.string().optional(),
});

/** Read the source-result HTTP door without hiding a host admission refusal. */
export async function readAppForkResponse(
  response: Pick<Response, "ok" | "status" | "json">,
): Promise<AppForkReceipt> {
  const fallback =
    response.status >= 500
      ? `The App source service is unavailable (HTTP ${String(response.status)}).`
      : `The host refused this fork request (HTTP ${String(response.status)}).`;
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    if (response.ok) throw invalidAppForkResponse(cause);
    throw appForkHttpError({
      status: response.status,
      code: undefined,
      message: fallback,
      cause,
    });
  }
  if (response.ok) return readAppForkResult(body);
  const source = Schema.decodeUnknownOption(appSourceForkResultSchema)(body);
  if (source._tag === "Some" && source.value.kind === "refused")
    throw new AppForkError(source.value.code, source.value.message, {
      cause: source.value,
    });
  const stated = hostForkFailureSchema.safeParse(body);
  const message = stated.success
    ? (stated.data.message ?? stated.data.error)
    : fallback;
  const code = stated.success ? stated.data.code : undefined;
  throw appForkHttpError({
    status: response.status,
    code,
    message,
    cause: { status: response.status, code, message },
  });
}
