import type { CreditNoticeFacts } from "./failure.js";
import { AppError } from "./errors.js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  createWhistle,
  type WhistleContribution,
  type WhistleRuntime,
} from "@fungi.computer/whistle";
import { registerCatalog } from "./commands.js";

import type { AppContext } from "./lifecycle.js";
import type { NoticeCenter, NoticeSnapshot } from "./notices.js";
import type {
  AppNoticeActionHandler,
  HostUi,
  AppStatusActionHandler,
  AppStatusItem,
} from "./ui.js";
import type { AppRoot } from "./root.js";
import type { ReadonlyStore } from "./store.js";

/** Read an SDK snapshot and release its subscription when the store changes. */
export function useStore<T>(
  store: ReadonlyStore<T> | undefined,
): T | undefined {
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribe(listener) ?? (() => undefined),
    [store],
  );
  const snapshot = useCallback(() => store?.get(), [store]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Read the App's live context (focus, visibility, Computer selection, any
 * pending open request), or null while there is no connected App. */
export function useAppContext(
  app: AppRoot | null | undefined,
): AppContext | null {
  return useStore(app?.context) ?? null;
}

/** Read the id of the Computer currently selected for this App, or null
 * when no App is connected or no Computer is selected yet. */
export function useComputerId(app: AppRoot | null | undefined): string | null {
  return useAppContext(app)?.computerId ?? null;
}

/**
 * Keep this window's status bar items current in the host while mounted, and
 * hear the person use them. Items compare by value; the bar clears on unmount.
 */
export function useWindowStatus(
  app: Pick<AppRoot, "ui"> | null | undefined,
  items: readonly AppStatusItem[],
  onAction?: AppStatusActionHandler,
  /** Hear a report the host refused, so the App can say so. */
  onReportFailure?: (cause: unknown) => void,
): void {
  const latest = useRef(items);
  latest.current = items;
  const handler = useRef(onAction);
  handler.current = onAction;
  const failed = useRef(onReportFailure);
  failed.current = onReportFailure;
  const key = JSON.stringify(items);
  const listening = onAction !== undefined;
  useEffect(() => {
    if (!app) return;
    void app.ui.reportStatus(latest.current).catch((cause: unknown) => {
      if (failed.current) failed.current(cause);
      else console.error("Window status report failed", cause);
    });
  }, [app, key]);
  useEffect(() => {
    if (!app || !listening) return;
    return app.ui.onStatusAction(
      (action) => handler.current?.(action) ?? false,
    );
  }, [app, listening]);
  useEffect(
    () => () => {
      void app?.ui.reportStatus([]).catch((cause: unknown) => {
        console.error("Window status report failed", cause);
      });
    },
    [app],
  );
}

/**
 * Ask before the page is reloaded or closed while `unsaved` is true. The
 * browser words the question; nothing is saved here.
 */
export function useUnsavedPageGuard(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [unsaved]);
}

/** Read the host's notice center: toasts to show, history, unread state. */
export function useNoticeFeed(center: NoticeCenter): NoticeSnapshot {
  return useSyncExternalStore(
    center.subscribe,
    center.snapshot,
    center.snapshot,
  );
}

/**
 * Hear the person use an action on one of this App's notices while mounted.
 * Answer by the notice's `key` and the action's `id`; the newest handler wins.
 */
export function useNoticeActions(
  app: AppRoot | null | undefined,
  onAction: AppNoticeActionHandler,
): void {
  const handler = useRef(onAction);
  handler.current = onAction;
  useEffect(() => {
    if (!app) return;
    return app.ui.onNoticeAction((action) => {
      handler.current(action);
    });
  }, [app]);
}

/**
 * Own one catalog's local slash runtime and host registrations. Memoize `build`
 * with useCallback; changing it replaces the catalog and its availability.
 */
export function useAppCommandCatalog(
  app: AppRoot | null | undefined,
  { sourceId, namespace }: Pick<WhistleContribution, "sourceId" | "namespace">,
  build: () => WhistleContribution["commands"],
): WhistleRuntime {
  const runtime = useMemo(() => createWhistle(), []);
  const catalog = useMemo(build, [build]);
  useEffect(() => {
    const lease = runtime.contribute({
      sourceId,
      namespace,
      commands: catalog,
    });
    return () => {
      lease.dispose();
    };
  }, [runtime, sourceId, namespace, catalog]);
  useEffect(
    () => (app ? registerCatalog(app.commands, catalog) : undefined),
    [app, catalog],
  );
  return runtime;
}

export {
  useHostNavigation,
  type HostNavigationOptions,
} from "./react-navigation.js";

export {
  ChromeProvider,
  useChrome,
  type ChromeCommand,
  type ChromeCrumb,
  type ChromeHistory,
  type ChromeParts,
  type ChromeView,
} from "./react-chrome.js";

/**
 * Read only while showing a credit refusal. Replacing the host immediately
 * discards its facts; closing Billing may refresh them but never retries work.
 */
export function useCreditNoticeFacts(
  ui: Pick<HostUi, "creditNoticeFacts"> | undefined,
  enabled: boolean,
) {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<
    Readonly<{
      ui: typeof ui;
      revision: number;
      facts: CreditNoticeFacts;
    }>
  >();
  useEffect(() => {
    setSnapshot(undefined);
    if (!enabled || ui?.creditNoticeFacts === undefined) return;
    let active = true;
    void ui.creditNoticeFacts().then(
      (facts) => {
        if (active) setSnapshot({ ui, revision, facts });
      },
      (cause: unknown) => {
        if (cause instanceof AppError && cause.code === "HOST_UNSUPPORTED")
          return;
        console.error("Credit notice facts could not be read");
      },
    );
    return () => {
      active = false;
    };
  }, [ui, enabled, revision]);
  const refresh = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);
  return {
    facts:
      enabled &&
      snapshot !== undefined &&
      snapshot.ui === ui &&
      snapshot.revision === revision
        ? snapshot.facts
        : undefined,
    /** Refresh displayed facts only; never authorize or launch another attempt. */
    refresh,
  };
}
