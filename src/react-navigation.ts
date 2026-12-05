import { useEffect, useRef } from "react";
import { AppError } from "./errors.js";
import type {
  AppBackHandler,
  AppForwardHandler,
  AppCrumb,
  AppHeaderCommand,
  AppHeaderStatus,
  AppNavigationState,
  HostNavigation,
} from "./window.js";

/** What an App's router can do now, and how it goes back. */
export type HostNavigationOptions = Readonly<{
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
  const latestBack = useRef(onBack);
  const latestForward = useRef(onForward);
  const latestCrumb = useRef(onCrumb);
  const latestAction = useRef(onAction);
  useEffect(() => {
    latestBack.current = onBack;
    latestForward.current = onForward;
    latestCrumb.current = onCrumb;
    latestAction.current = onAction;
  }, [onBack, onForward, onCrumb, onAction]);

  useEffect(() => {
    if (!navigation) return undefined;
    const releaseBack = navigation.onBack(() => latestBack.current());
    const releaseForward = navigation.onForward(() => latestForward.current());
    const releaseActivation = navigation.onActivate((activation) => {
      if (activation.kind === "action") {
        const handler = latestAction.current;
        handler?.(activation.actionId);
        return handler !== undefined;
      }
      const handler = latestCrumb.current;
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
  const lists = JSON.stringify([crumbs, primary, menu, status]);
  const latestLists = useRef({ crumbs, primary, menu, status });
  useEffect(() => {
    latestLists.current = { crumbs, primary, menu, status };
  }, [crumbs, primary, menu, status]);
  // Each change replaces the last report; only unmount withdraws Back and Forward.
  useEffect(() => {
    if (!navigation) return;
    let state: AppNavigationState = { canGoBack, canGoForward };
    if (title !== undefined) state = { ...state, title };
    const current = latestLists.current;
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

function report(
  navigation: HostNavigation,
  state: Parameters<HostNavigation["publish"]>[0],
): void {
  navigation.publish(state).catch((cause: unknown) => {
    // A closing App has no host left to tell; anything else is a real fault.
    if (cause instanceof AppError && cause.code === "DISCONNECTED") return;
    console.warn("App navigation report failed", cause);
  });
}
