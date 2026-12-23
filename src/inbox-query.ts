import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { EventSource } from "eventsource";
import * as z from "zod";
import { useStore } from "./react.js";
import { agentSessionRead, agentSessionWrite, openAppInbox } from "./agents.js";
import { AppError } from "./errors.js";
import { reportCatchFailure } from "./failure.js";
import { watchMemberInbox, type LaterMemberInboxItem } from "./inbox.js";
import type { AppRoot } from "./root.js";
import type { Disposer } from "./store.js";
import { queryKeys, useFeedQuery, type FeedSnapshot } from "./query.js";
import { scopeMeta, type QueryApp } from "./internal/query-scope.js";

function hasInbox(app: QueryApp | null): boolean {
  return (
    app?.capabilities.has(agentSessionRead) === true ||
    app?.capabilities.has(agentSessionWrite) === true
  );
}

/** One shared inbox watch; reloads and stream failures retain the last live rows. */
export function useMemberInbox(app: QueryApp | null) {
  useStore(app?.context);
  const client = useQueryClient();
  const computerId = app?.context.get().computerId;
  const queryKey = useMemo(
    () => queryKeys.of(app, "member-inbox"),
    [app, computerId],
  );
  const watch = useCallback(
    (
      onChange: (
        snapshot: FeedSnapshot<readonly LaterMemberInboxItem[]>,
      ) => void,
      signal: AbortSignal,
    ) => {
      if (app?.context.get().computerId !== computerId)
        throw new AppError("The selected Computer changed", {
          code: "SELECTION_CHANGED",
          retryable: false,
        });
      // An Agent's name or avatar changed: the directory reads it again, so the
      // header, lists and pickers follow without a reload.
      return watchInbox(app, onChange, signal, () => {
        void client.invalidateQueries({
          queryKey: queryKeys.of(app, "agents"),
        });
      });
    },
    [app, computerId, client],
  );
  const query = useFeedQuery(queryKey, watch, {
    enabled: app !== null,
    meta: scopeMeta(app, () => hasInbox(app)),
  });
  // A watch has no completion promise; refreshing restarts it in the cache.
  const refresh = useCallback((): void => {
    void client.invalidateQueries({ queryKey, exact: true });
  }, [client, queryKey]);
  const visit = useCallback(
    async (agentId: string, sessionId: string) => {
      if (!app)
        throw new AppError("No App connection", {
          code: "DISCONNECTED",
          retryable: true,
        });
      const admitted = hasInbox(app);
      try {
        const transport = await openAppInbox(app.capabilities);
        try {
          const response = await transport.fetch(
            `${transport.baseUrl}/inbox/visits`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ agentId, sessionId }),
            },
          );
          if (!response.ok && response.status !== 404)
            throw new AppError("Visit was not recorded", {
              code: "HOST_FAILURE",
              retryable: true,
            });
        } finally {
          await transport.close();
        }
      } catch (cause) {
        // A background visit belongs to its grants. Once revoked or disposed,
        // its cancellation has no live view to report an operation failure to.
        if (
          !hasInbox(app) &&
          (admitted ||
            (cause instanceof AppError && cause.code === "DISCONNECTED"))
        )
          return;
        throw cause;
      }
    },
    [app],
  );
  return {
    items: query.data?.data ?? [],
    status: query.isError
      ? ("error" as const)
      : (query.data?.status ?? ("loading" as const)),
    // The query's own failure (the watch could not start), else the feed's.
    error:
      query.error ?? (query.data?.status === "error" ? query.data.error : null),
    /** Restart the inbox watch; use after a change that the live feed
     * would not otherwise observe. */
    refresh,
    /** Record that the member visited one agent session, so the inbox
     * can clear its unread state for it. */
    visit,
  };
}

async function watchInbox(
  app: Pick<AppRoot, "capabilities"> | null,
  onChange: (snapshot: FeedSnapshot<readonly LaterMemberInboxItem[]>) => void,
  signal: AbortSignal,
  refreshAgents?: () => void,
): Promise<Disposer> {
  if (!app)
    throw new AppError("No App connection", {
      code: "DISCONNECTED",
      retryable: true,
    });
  const transport = await openAppInbox(app.capabilities);
  const close = () => {
    void transport.close().catch((cause: unknown) => {
      reportCatchFailure("inbox.query-close", cause);
    });
  };
  if (signal.aborted) {
    close();
    return () => undefined;
  }
  const feed = watchMemberInbox({
    baseUrl: transport.baseUrl,
    fetch: transport.fetch,
    openEvents: (url) => {
      const source = new EventSource(url, {
        fetch: (input, init) => transport.fetch(input, init),
      });
      return {
        addEventListener: (type, listener) => {
          source.addEventListener(type, (event) => {
            if (type === "open" || type === "error")
              listener(new MessageEvent(type));
            else if (event instanceof MessageEvent)
              listener(
                new MessageEvent<string>(type, {
                  data: z.string().parse(event.data),
                }),
              );
          });
        },
        close: () => {
          source.close();
        },
      };
    },
    onChange: (snapshot) => {
      onChange(
        snapshot.status === "live"
          ? { status: "live", data: snapshot.items }
          : snapshot.status === "error"
            ? { status: "error", error: snapshot.error }
            : { status: "loading" },
      );
    },
    onAgentChanged: () => {
      refreshAgents?.();
    },
    // A reconnect skips what changed meanwhile, renames included.
    onReloaded: () => {
      refreshAgents?.();
    },
  });
  return () => {
    feed.close();
    close();
  };
}
