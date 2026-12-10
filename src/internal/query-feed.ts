import {
  experimental_streamedQuery,
  useQuery,
  type QueryKey,
  type QueryMeta,
} from "@tanstack/react-query";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { AppError } from "../errors.js";
import type { Disposer } from "../store.js";
import { retryTransientRead, transientReadDelay } from "./transient-retry.js";

/** A feed can lose its connection without losing its last owner snapshot. */
export type FeedSnapshot<T> =
  | Readonly<{ status: "live"; data: T }>
  | Readonly<{ status: "loading"; data?: T }>
  /** A failed feed says why: the typed failure its owner stated. */
  | Readonly<{ status: "error"; data?: T; error?: AppError }>;

/** Start a live feed, calling `onChange` with each snapshot until
 * `signal` aborts; the returned (or resolved) Disposer tears it down. */
export type FeedWatch<T> = (
  onChange: (snapshot: FeedSnapshot<T>) => void,
  signal: AbortSignal,
) => Disposer | Promise<Disposer>;

function retain<T>(
  previous: FeedSnapshot<T>,
  next: FeedSnapshot<T>,
): FeedSnapshot<T> {
  return next.status === "live"
    ? next
    : { ...next, data: next.data ?? previous.data };
}

/** Query owns sharing and teardown; Effect supplies a bounded latest-snapshot queue. */
export function useFeedQuery<T>(
  queryKey: QueryKey,
  watch: FeedWatch<T>,
  options: { enabled?: boolean; meta?: QueryMeta } = {},
) {
  return useQuery<FeedSnapshot<T>, AppError>({
    queryKey,
    ...options,
    retry: retryTransientRead,
    retryDelay: transientReadDelay,
    staleTime: Infinity,
    refetchOnMount: "always",
    queryFn: experimental_streamedQuery<FeedSnapshot<T>, FeedSnapshot<T>>({
      initialValue: { status: "loading" },
      refetchMode: "append",
      reducer: retain,
      streamFn: ({ signal }) =>
        Stream.toAsyncIterable(
          Stream.callback<FeedSnapshot<T>, AppError>(
            (queue) =>
              Effect.gen(function* () {
                let latest: FeedSnapshot<T> = { status: "loading" };
                const end = () => {
                  Queue.endUnsafe(queue);
                };
                yield* Effect.acquireRelease(
                  Effect.sync(() => {
                    signal.addEventListener("abort", end, { once: true });
                  }),
                  () =>
                    Effect.sync(() => {
                      signal.removeEventListener("abort", end);
                    }),
                );
                if (signal.aborted) {
                  end();
                  return;
                }
                yield* Effect.acquireRelease(
                  Effect.tryPromise({
                    try: () =>
                      Promise.resolve(
                        watch((snapshot) => {
                          latest = retain(latest, snapshot);
                          Queue.offerUnsafe(queue, latest);
                        }, signal),
                      ),
                    catch: queryError,
                  }),
                  (release) => Effect.sync(release),
                );
              }).pipe(Effect.catch((error) => Queue.fail(queue, error))),
            { bufferSize: 1, strategy: "sliding" },
          ),
        ),
    }),
  });
}

export function queryError(cause: unknown): AppError {
  return cause instanceof AppError
    ? cause
    : new AppError("App operation failed", {
        cause,
        code: "HOST_FAILURE",
        retryable: false,
      });
}
