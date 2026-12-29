import { restoringAppError } from "./internal/app-error-restore.js";
import { rpcFetchHandleSchema } from "./internal/rpc-fetch-handle.js";
import * as Schema from "effect/Schema";
import * as z from "zod";
import { AppError } from "./errors.js";
import { EventSource } from "eventsource";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcHandleSchema,
  rpcDataSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";
import { createReadonlyStore } from "./internal/store.js";
import { reportCatchFailure } from "./failure.js";
import type { ReadonlyStore } from "./store.js";
import {
  AppStorageError,
  appStorageKeyNameSchema,
  appStorageWriteSchema,
  appStorageResetSchema,
  appStorageClaimSchema,
  appStorageReadResultSchema,
  appStorageMutationResultSchema,
  appStorageClaimResultSchema,
  appStorageEventSchema,
  type AppStorageResult,
  type AppStorageWrite,
  type AppStorageReset,
  type AppStorageClaim,
  type AppStorageClaimed,
  type ResolvedAppStorage,
} from "./storage-wire.js";
export * from "./storage-wire.js";

/**
 * A live subscription to one storage key's resolved value: read the
 * current value, subscribe to changes, and close when done watching.
 */
export type AppStorageWatch = ReadonlyStore<ResolvedAppStorage> &
  Disposable & {
    /** Stop watching and release the underlying event subscription. */
    close(): void;
    /**
     * Listen for the watch failing after its first snapshot: the stream or a
     * later read was refused, or the host's capability went away. The watch
     * has closed itself and the listener hears the cause once, replayed if it
     * subscribes late. A `close()` from the owner is never a failure, so a
     * watch the owner closed stays silent. The owner reports it.
     */
    onFailure(listener: (cause: AppStorageError) => void): () => void;
  };
/** This App's storage client, scoped to its declared member/team data. */
export type AppStorage = Readonly<{
  /** Read the resolved value for `key`, merging team and member layers. */
  read(key: string): Promise<ResolvedAppStorage>;
  /**
   * Write a value for a key and scope, optionally conditioned on
   * `basedOn` revision; resolves with the resulting revision.
   */
  write(input: AppStorageWrite): Promise<{ revision: number }>;
  /**
   * Clear a key's value for a scope, optionally conditioned on
   * `basedOn` revision; resolves with the resulting revision.
   */
  reset(input: AppStorageReset): Promise<{ revision: number }>;
  /**
   * Store `value` in a key's layer only if that layer is absent; otherwise
   * keep the value already there. Resolves with the layer either way, so
   * concurrent first writers all settle on the winner's value without a
   * `conflict`.
   */
  claim(input: AppStorageClaim): Promise<AppStorageClaimed>;
  /** Resolves after the first admitted snapshot; close when the consumer leaves. */
  watch(key: string): Promise<AppStorageWatch>;
}>;
// What the host answers. A field of a later release is dropped, not refused.
const data = <A>(schema: Schema.Codec<A, unknown>) =>
  rpcDataSchema(
    z.unknown().transform((value) => Schema.decodeUnknownSync(schema)(value)),
  );
/**
 * A live object capability backing one key's change-event stream,
 * adapted to Fetch so it can drive an `EventSource`.
 */
export type AppStorageEventHandle = Disposable & {
  /** Forward one `EventSource` request to the host's event stream. */
  fetch(request: Request): Promise<Response>;
  /** Release the change-event stream's underlying object capability. */
  close(): Promise<void>;
};
/**
 * The raw wire contract this capability negotiates with the host,
 * before client-side input validation and error unwrapping.
 */
export type AppStorageWire = {
  /**
   * Read a key's resolved value over the wire; resolves with an
   * accepted value or a rejection code.
   */
  read(key: string): Promise<AppStorageResult<ResolvedAppStorage>>;
  /**
   * Write a key's value over the wire; resolves with the accepted
   * revision or a rejection code.
   */
  write(
    input: AppStorageWrite,
  ): Promise<AppStorageResult<{ revision: number }>>;
  /**
   * Reset a key's value over the wire; resolves with the accepted
   * revision or a rejection code.
   */
  reset(
    input: AppStorageReset,
  ): Promise<AppStorageResult<{ revision: number }>>;
  /**
   * Claim a key's absent layer over the wire; resolves with the settled
   * layer or a rejection code.
   */
  claim(input: AppStorageClaim): Promise<AppStorageResult<AppStorageClaimed>>;
  /** Open the change-event stream for a key, as a Fetch-adapted handle. */
  openEvents(key: string): Promise<AppStorageEventHandle>;
};
const rawSchema: z.ZodType<AppStorageWire> = rpcHandleSchema({
  read: rpcMethod(data(appStorageReadResultSchema)),
  write: rpcMethod(data(appStorageMutationResultSchema)),
  reset: rpcMethod(data(appStorageMutationResultSchema)),
  claim: rpcMethod(data(appStorageClaimResultSchema)),
  openEvents: rpcMethod(rpcFetchHandleSchema),
});
const isSelectionRefusal = Schema.is(
  Schema.Struct({ reason: Schema.Literal("selection_changed") }),
);
const unwrap = <A>(result: AppStorageResult<A>): A => {
  if (result.kind === "rejected")
    throw new AppStorageError(result.code, result);
  return result.value;
};
const parseInput = <A>(schema: Schema.Codec<A, unknown>, value: A): A => {
  const parsed = Schema.decodeUnknownResult(schema, {
    onExcessProperty: "error",
  })(value);
  if (parsed._tag === "Failure")
    throw new AppStorageError("invalid", { cause: parsed.failure });
  return parsed.success;
};
/** A read that fails `unavailable` is a transient host failure: retry it. */
const initialReadAttempts = 8;
const retryDelay = (attempt: number) => Math.min(250 * 2 ** attempt, 5_000);
const parseKey = (key: string) => parseInput(appStorageKeyNameSchema, key);
async function storageCall<A>(operation: () => Promise<A>): Promise<A> {
  try {
    return await restoringAppError(operation);
  } catch (cause) {
    if (cause instanceof AppStorageError) throw cause;
    throw new AppStorageError("unavailable", { cause });
  }
}
function client(raw: AppStorageWire): AppStorage {
  const read = async (key: string) =>
    unwrap(await storageCall(() => raw.read(parseKey(key))));
  return {
    read,
    write: async (input) =>
      unwrap(
        await storageCall(() =>
          raw.write(parseInput(appStorageWriteSchema, input)),
        ),
      ),
    reset: async (input) =>
      unwrap(
        await storageCall(() =>
          raw.reset(parseInput(appStorageResetSchema, input)),
        ),
      ),
    claim: async (input) =>
      unwrap(
        await storageCall(() =>
          raw.claim(parseInput(appStorageClaimSchema, input)),
        ),
      ),
    async watch(input) {
      const key = parseKey(input);
      const handle = await storageCall(() => raw.openEvents(key));
      let closed = false;
      let failed: AppStorageError | undefined;
      const failureListeners = new Set<(cause: AppStorageError) => void>();
      const isClosed = () => closed;
      let loading: Promise<void> | undefined;
      let dirty = false;
      const shouldRead = () => dirty && !isClosed();
      let store:
        ReturnType<typeof createReadonlyStore<ResolvedAppStorage>> | undefined;
      let resolveInitial: (value: AppStorageWatch) => void = () => undefined;
      let rejectInitial: (error: AppStorageError) => void = () => undefined;
      const initial = new Promise<AppStorageWatch>((resolve, reject) => {
        resolveInitial = resolve;
        rejectInitial = reject;
      });
      const events = new EventSource(
        "https://app-storage.fungi.invalid/events",
        {
          fetch: async (url, init) => {
            const response = await handle.fetch(new Request(url, init));
            if (!response.ok) {
              const body: unknown = await response.json();
              const parsed = Schema.decodeUnknownResult(
                appStorageReadResultSchema,
              )(body);
              const failure = new AppStorageError(
                parsed._tag === "Success" && parsed.success.kind === "rejected"
                  ? parsed.success.code
                  : "unavailable",
                response.status === 409 && isSelectionRefusal(body)
                  ? {
                      cause: new AppError("The App selection changed", {
                        code: "SELECTION_CHANGED",
                        retryable: false,
                      }),
                    }
                  : undefined,
              );
              fail(failure);
              throw failure;
            }
            return response;
          },
        },
      );
      const close = () => {
        if (closed) return;
        closed = true;
        events.close();
        rejectInitial(new AppStorageError("unavailable"));
        void handle
          .close()
          .catch((cause: unknown) => {
            reportCatchFailure("storage.watch.close", cause);
          })
          .finally(() => {
            handle[Symbol.dispose]();
          });
      };
      const fail = (cause: unknown) => {
        const failure =
          cause instanceof AppStorageError
            ? cause
            : new AppStorageError("unavailable", { cause });
        rejectInitial(failure);
        if (!closed && failed === undefined) {
          failed = failure;
          for (const listener of failureListeners) listener(failure);
        }
        close();
      };
      // Wait out a transient `unavailable` read with bounded backoff. Only a
      // permanent refusal, or an initial read that never succeeds, escapes.
      const readSettled = async (): Promise<ResolvedAppStorage | undefined> => {
        for (let attempt = 0; ; attempt += 1) {
          try {
            return await read(key);
          } catch (cause) {
            const transient =
              cause instanceof AppStorageError && cause.code === "unavailable";
            if (
              !transient ||
              isClosed() ||
              (store === undefined && attempt + 1 >= initialReadAttempts)
            )
              throw cause;
            await new Promise<void>((resolve) =>
              setTimeout(resolve, retryDelay(attempt)),
            );
            if (isClosed()) return undefined;
          }
        }
      };
      const refresh = () => {
        dirty = true;
        if (loading !== undefined || closed) return;
        loading = (async () => {
          while (shouldRead()) {
            dirty = false;
            const next = await readSettled();
            if (next === undefined || isClosed()) return;
            if (store === undefined) {
              const first = createReadonlyStore(next);
              store = first;
              resolveInitial({
                get: () => first.get(),
                subscribe: (listener) => first.subscribe(listener),
                close,
                onFailure: (listener) => {
                  if (failed !== undefined) {
                    listener(failed);
                    return () => undefined;
                  }
                  failureListeners.add(listener);
                  return () => failureListeners.delete(listener);
                },
                [Symbol.dispose]: close,
              });
            } else store.update(next);
          }
        })()
          .catch(fail)
          .finally(() => {
            loading = undefined;
            if (dirty && !closed) refresh();
          });
      };
      // The owner emits ready only after registering the subscription. Reading
      // then closes the initial-read/subscription race and every reconnect gap.
      events.addEventListener("ready", refresh);
      events.addEventListener("changed", (event) => {
        const changed = Schema.decodeUnknownResult(
          Schema.fromJsonString(appStorageEventSchema),
        )(event.data);
        if (changed._tag === "Failure") fail(changed.failure);
        else if (changed.success.key !== key)
          fail(new AppStorageError("invalid"));
        else refresh();
      });
      // A stream error before the first read is transient while the stream
      // can still reconnect, within the same bound as the initial read.
      let openErrors = 0;
      events.onerror = (cause) => {
        if (events.readyState === EventSource.CLOSED) fail(cause);
        else if (
          store === undefined &&
          (openErrors += 1) >= initialReadAttempts
        )
          fail(cause);
      };
      return initial;
    },
  };
}
/** This App's own declared data. The host seals App and member identities. */
export const appStorage: CapabilityContract<AppStorage> = defineCapability(
  "app.storage",
  1,
  z.lazy(() => rawSchema.transform(client)),
);
