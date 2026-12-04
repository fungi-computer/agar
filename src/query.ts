import {
  QueryClient,
  hashKey,
  mutationOptions,
  queryOptions,
  type MutationFunction,
  type QueryKey,
} from "@tanstack/react-query";
import type { CapabilityContract } from "./capabilities.js";
import { AppError } from "./errors.js";
import type { Disposer } from "./store.js";
import { queryError } from "./internal/query-feed.js";
import { scopes, scopeMeta, type QueryApp } from "./internal/query-scope.js";
export type { QueryApp } from "./internal/query-scope.js";
import {
  retryTransientRead,
  transientReadDelay,
} from "./internal/transient-retry.js";

export { useFeedQuery } from "./internal/query-feed.js";
export type { FeedSnapshot, FeedWatch } from "./internal/query-feed.js";

/** Cache identity belongs to an App surface and its selected Computer. */
export const queryKeys = {
  /** Build a cache key scoped to this App's surface and its currently
   * selected Computer, followed by the given key parts. */
  of(app: QueryApp | null, ...parts: QueryKey) {
    return [
      app?.identity.surfaceId ?? null,
      app?.context.get().computerId ?? null,
      ...parts,
    ] as const;
  },
};

/** App defaults and grant lifetime binding, using the host's ordinary cache. */
export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  const bindings = new Map<string, { app: QueryApp; release: Disposer }>();
  client.getQueryCache().subscribe((event) => {
    const query = event.query;
    if (event.type === "removed") {
      bindings.get(query.queryHash)?.release();
      bindings.delete(query.queryHash);
      return;
    }
    const app = query.meta && scopes.get(query.meta)?.app;
    const previous = bindings.get(query.queryHash);
    if (previous?.app === app) return;
    previous?.release();
    bindings.delete(query.queryHash);
    if (!app) return;
    const reset = () => {
      // The host publishes new grants before the accompanying Computer context.
      // Clear revoked data and cancel old reads only after that atomic RPC turn.
      queueMicrotask(() => {
        if (
          client.getQueryCache().get(query.queryHash) !== query ||
          bindings.get(query.queryHash)?.app !== app
        )
          return;
        const scope = query.meta && scopes.get(query.meta);
        if (scope?.app !== app) return;
        if (!scope.available()) {
          // Cancel and clear revoked reads without refetching. Retain the
          // grant subscription so a later grant can restart an active observer.
          query.reset();
          return;
        }
        void client.resetQueries({
          predicate: (candidate) => candidate === query,
        });
      });
    };
    const release = app.capabilities.subscribe(reset);
    bindings.set(query.queryHash, { app, release });
    // Reconnecting the same logical surface replaces its remote handles too.
    if (previous) reset();
  });
  return client;
}

/** Decode capabilities through their owner; Query owns cancellation and retries. */
export function capabilityQuery<H, T>(
  app: QueryApp | null,
  contract: CapabilityContract<H>,
  queryKey: QueryKey,
  run: (handle: H, signal: AbortSignal) => Promise<T>,
) {
  const computerId = app?.context.get().computerId;
  return queryOptions<T, AppError>({
    queryKey,
    meta: scopeMeta(app, () => app?.capabilities.has(contract) === true),
    enabled: app !== null,
    retry: retryTransientRead,
    retryDelay: transientReadDelay,
    queryFn: async ({ signal }) => {
      try {
        if (!app)
          throw new AppError("No App connection", {
            code: "DISCONNECTED",
            retryable: true,
          });
        if (app.context.get().computerId !== computerId)
          throw new AppError("The selected Computer changed", {
            code: "SELECTION_CHANGED",
            retryable: false,
          });
        return await run(app.capabilities.require(contract), signal);
      } catch (cause) {
        throw queryError(cause);
      }
    },
  });
}

/**
 * Optimistic writes for one cache entry, followed by owner reconciliation.
 * Apply must return new data. Concurrent writes to this key run in order;
 * queued writes wait for reconciliation instead of stacking rollback snapshots.
 */
export function optimisticMutation<TData, TVars, TResult = unknown>(options: {
  queryKey: QueryKey;
  mutationFn: MutationFunction<TResult, TVars>;
  apply: (previous: TData, variables: TVars) => TData;
}) {
  return mutationOptions<
    TResult,
    AppError,
    TVars,
    { previous: TData; optimistic: TData | undefined } | undefined
  >({
    mutationKey: options.queryKey,
    scope: { id: hashKey(options.queryKey) },
    mutationFn: async (variables, context) => {
      try {
        return await options.mutationFn(variables, context);
      } catch (cause) {
        throw queryError(cause);
      }
    },
    onMutate: async (variables, { client }) => {
      if (client.isMutating({ mutationKey: options.queryKey, exact: true }) > 1)
        return undefined;
      await client.cancelQueries({ queryKey: options.queryKey, exact: true });
      const previous = client.getQueryData<TData>(options.queryKey);
      if (previous === undefined) return undefined;
      client.setQueryData(options.queryKey, options.apply(previous, variables));
      return {
        previous,
        optimistic: client.getQueryData<TData>(options.queryKey),
      };
    },
    onError: (_error, _variables, snapshot, { client }) => {
      if (
        snapshot &&
        client.getQueryData(options.queryKey) === snapshot.optimistic
      )
        client.setQueryData(options.queryKey, snapshot.previous);
    },
    onSettled: (_data, _error, _variables, _snapshot, { client }) =>
      client.invalidateQueries({ queryKey: options.queryKey, exact: true }),
  });
}
