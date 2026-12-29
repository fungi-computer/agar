import { useEffect, useRef } from "react";
import { AppError } from "./errors.js";
import type {
  AppBackHandler,
  AppForwardHandler,
  AppView,
  AppCrumb,
  AppHeaderCommand,
  AppHeaderStatus,
  AppNavigationState,
  HostNavigation,
} from "./window.js";

/** What an App's router can do now, and how it goes back. */
export type HostNavigationOptions = Readonly<{
  views?: readonly AppView[] | undefined;
  view?: string | undefined;
  /** Select a sibling view requested by the host. */
  onView?: ((id: string) => void) | undefined;
  canGoBack: boolean;
  /** Whether Forward has somewhere to go; shows Forward in window chrome. */
  canGoForward: boolean;
  /** The current page's title, shown after the App name in window chrome. */
  title?: string | undefined;
  /** The App's path, shown in the window header in place of the title. */
  crumbs?: readonly AppCrumb[] | undefined;
  /** The view's main commands, as header buttons. */
  primary?: readonly AppHeaderCommand[] | undefined;
  /** Less common commands, behind the header's overflow menu. */
  menu?: readonly AppHeaderCommand[] | undefined;
  /** Facts about the view, shown as muted text with a status bead. */
  status?: readonly AppHeaderStatus[] | undefined;
  onBack: AppBackHandler;
  onForward: AppForwardHandler;
  /** The person chose a crumb, or a sibling from a switcher crumb. */
  onCrumb?: ((crumbId: string, siblingId?: string) => void) | undefined;
  /** The person used a primary or menu command. */
  onAction?: ((actionId: string) => void) | undefined;
}>;

/**
 * Publish an App's navigation state to its host and own the host's Back
 * requests while mounted. Pass `app?.window.navigation`; with no connected
 * App it does nothing. Unmounting withdraws Back from the host chrome.
 */
export function useHostNavigation(
  navigation: HostNavigation | null | undefined,
  {
    views,
    view,
    onView,
    canGoBack,
    canGoForward,
    title,
    crumbs,
    primary,
    menu,
    status,
    onBack,
    onForward,
    onCrumb,
    onAction,
  }: HostNavigationOptions,
): void {
  const latest = useRef({
    onBack,
    onForward,
    onCrumb,
    onAction,
    onView,
    crumbs,
    primary,
    menu,
    status,
    views,
    view,
  });
  useEffect(() => {
    latest.current = {
      onBack,
      onForward,
      onCrumb,
      onAction,
      onView,
      crumbs,
      primary,
      menu,
      status,
      views,
      view,
    };
  }, [
    onBack,
    onForward,
    onCrumb,
    onAction,
    onView,
    crumbs,
    primary,
    menu,
    status,
    views,
    view,
  ]);

  useEffect(() => {
    if (!navigation) return undefined;
    const releaseBack = navigation.onBack(() => latest.current.onBack());
    const releaseForward = navigation.onForward(() =>
      latest.current.onForward(),
    );
    const releaseActivation = navigation.onActivate((activation) => {
      if (activation.kind === "view") {
        const handler = latest.current.onView;
        handler?.(activation.viewId);
        return handler !== undefined;
      }
      if (activation.kind === "action") {
        const handler = latest.current.onAction;
        handler?.(activation.actionId);
        return handler !== undefined;
      }
      const handler = latest.current.onCrumb;
      if (activation.siblingId === undefined) handler?.(activation.crumbId);
      else handler?.(activation.crumbId, activation.siblingId);
      return handler !== undefined;
    });
    return () => {
      releaseBack();
      releaseForward();
      releaseActivation();
      report(navigation, { canGoBack: false, canGoForward: false });
    };
  }, [navigation]);

  // Callers pass fresh arrays each render; the report follows their content.
  const lists = JSON.stringify([crumbs, primary, menu, status, views, view]);
  // Each change replaces the last report; only unmount withdraws Back and Forward.
  useEffect(() => {
    if (!navigation) return;
    let state: AppNavigationState = { canGoBack, canGoForward };
    if (title !== undefined) state = { ...state, title };
    const current = latest.current;
    if (current.views !== undefined) state = { ...state, views: current.views };
    if (current.view !== undefined) state = { ...state, view: current.view };
    if (current.crumbs !== undefined)
      state = { ...state, crumbs: current.crumbs };
    if (current.primary !== undefined)
      state = { ...state, primary: current.primary };
    if (current.menu !== undefined) state = { ...state, menu: current.menu };
    if (current.status !== undefined)
      state = { ...state, status: current.status };
    report(navigation, state);
  }, [navigation, canGoBack, canGoForward, title, lists]);
}

/**
 * A host that refuses a report keeps showing the one before it, so the refusal
 * is followed by the one state that matters most, which every host has room for.
 */
function report(navigation: HostNavigation, state: AppNavigationState): void {
  send(navigation, state, "app_navigation_refused", () => {
    const urgent =
      state.status?.find((item) => item.tone === "error") ?? state.status?.[0];
    if (urgent === undefined) return;
    const { canGoBack, canGoForward } = state;
    send(
      navigation,
      { canGoBack, canGoForward, status: [urgent] },
      "app_navigation_state_refused",
    );
  });
}

function send(
  navigation: HostNavigation,
  state: AppNavigationState,
  event: "app_navigation_refused" | "app_navigation_state_refused",
  otherwise?: () => void,
): void {
  navigation.publish(state).catch((cause: unknown) => {
    // A closing App has no host left to tell; anything else is a real fault.
    if (cause instanceof AppError && cause.code === "DISCONNECTED") return;
    console.warn(event, cause);
    otherwise?.();
  });
}
