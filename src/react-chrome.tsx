import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  APP_NAVIGATION_PRIMARY_MAX,
  type AppView,
  type AppCrumb,
  type AppHeaderCommand,
  type AppHeaderStatus,
  type HostNavigation,
} from "./window.js";
import { useHostNavigation } from "./react-navigation.js";
import {
  fitCommands,
  fitCrumbs,
  fitMenu,
  fitStatus,
} from "./internal/chrome-fit.js";

/** A path crumb with what choosing it (or one of its siblings) does. */
export type ChromeCrumb = AppCrumb & {
  /** Activate this crumb or the selected sibling. */
  select?: (siblingId?: string) => void;
};
/** A header command with what it does. */
export type ChromeCommand = AppHeaderCommand & {
  /** Activate the command in its owning App part. */
  run: () => void;
};
/** The App's history: Back and Forward move between places already visited. */
export type ChromeHistory = Readonly<{
  canGoBack: boolean;
  canGoForward: boolean;
  /** Return to the previous place, if one exists. */
  back: () => boolean;
  /** Return to the next place, if one exists. */
  forward: () => boolean;
}>;

/** One sibling view, rendered by the host. */
export type ChromeView = AppView;

/** What one part of the App adds to the window header the host draws. */
export type ChromeParts = Readonly<{
  views?: Readonly<{
    items: readonly ChromeView[];
    value: string;
    /** Select a sibling view in its owning App part. */
    select: (id: string) => void;
  }>;
  crumbs?: readonly ChromeCrumb[];
  primary?: readonly ChromeCommand[];
  menu?: readonly ChromeCommand[];
  status?: readonly AppHeaderStatus[];
  history?: ChromeHistory;
}>;

type Register = (key: string, parts: ChromeParts | null) => void;
const Registry = createContext<Register | null>(null);

/** The wire carries data only; what a crumb or command does stays here. */
function crumbData(crumb: ChromeCrumb): AppCrumb {
  const { id, label } = crumb;
  return crumb.siblings === undefined
    ? { id, label }
    : { id, label, siblings: crumb.siblings };
}
function commandData(item: ChromeCommand): AppHeaderCommand {
  let data: AppHeaderCommand = { id: item.id, label: item.label };
  if (item.icon !== undefined) data = { ...data, icon: item.icon };
  if (item.variant !== undefined) data = { ...data, variant: item.variant };
  if (item.tone !== undefined) data = { ...data, tone: item.tone };
  if (item.statusTone !== undefined)
    data = { ...data, statusTone: item.statusTone };
  if (item.disabled !== undefined) data = { ...data, disabled: item.disabled };
  if (item.expanded !== undefined) data = { ...data, expanded: item.expanded };
  if (item.hint !== undefined) data = { ...data, hint: item.hint };
  return data;
}

/**
 * A host refuses a whole report with more buttons than it takes, so the ones
 * past its room go to the top of the menu. The root part's go first: what the
 * other parts offer is about what is on screen.
 */
function headerCommands(parts: readonly ChromeParts[]) {
  const owned = parts.map((part) => part.primary ?? []);
  const shown = new Set(
    [...owned.slice(1).flat(), ...owned.slice(0, 1).flat()].slice(
      0,
      APP_NAVIGATION_PRIMARY_MAX,
    ),
  );
  const all = parts.flatMap((part) => part.primary ?? []);
  return {
    primary: all.filter((item) => shown.has(item)),
    menu: [
      ...all.filter((item) => !shown.has(item)),
      ...parts.flatMap((part) => part.menu ?? []),
    ],
  };
}

/**
 * An App has no chrome of its own: the host draws one header row, and each
 * part of the App adds its crumbs, commands and status to it in the order
 * the parts first appeared.
 */
export function ChromeProvider({
  navigation,
  root,
  children,
}: {
  navigation: HostNavigation | undefined;
  root: string;
  children: ReactNode;
}) {
  const [parts, setParts] = useState<ReadonlyMap<string, ChromeParts>>(
    new Map(),
  );
  const register = useCallback<Register>((key, next) => {
    setParts((current) => {
      const updated = new Map(current);
      if (next === null) updated.delete(key);
      else updated.set(key, next);
      return updated;
    });
  }, []);
  // The root part owns the start of the path; other parts extend it.
  const all = [...parts]
    .sort(([left], [right]) => Number(right === root) - Number(left === root))
    .map(([, part]) => part);
  const owners = all.filter((part) => part.views !== undefined);
  if (owners.length > 1) throw new Error("Only one Chrome part may own views");
  const views = owners[0]?.views;
  const crumbs = fitCrumbs(all.flatMap((part) => part.crumbs ?? []));
  const commands = headerCommands(all);
  const primary = fitCommands(commands.primary);
  const menu = fitMenu(commands.menu, primary);
  const history = all.find((part) => part.history !== undefined)?.history;
  const published = {
    canGoBack: history?.canGoBack === true,
    canGoForward: history?.canGoForward === true,
    onForward: () => history?.forward() ?? false,
    onBack: () => history?.back() ?? false,
    onCrumb: (crumbId: string, siblingId?: string) => {
      crumbs.find((crumb) => crumb.id === crumbId)?.select?.(siblingId);
    },
    onAction: (actionId: string) => {
      [...primary, ...menu].find((item) => item.id === actionId)?.run();
    },
    status: fitStatus(all.flatMap((part) => part.status ?? [])),
  };
  useHostNavigation(navigation, {
    ...published,
    views: views?.items,
    view: views?.value,
    onView: views?.select,
    crumbs: crumbs.map(crumbData),
    primary: primary.map(commandData),
    menu: menu.map(commandData),
  });
  return <Registry.Provider value={register}>{children}</Registry.Provider>;
}

/** Add this part's crumbs, commands and status to the header while mounted. */
export function useChrome(key: string, parts: ChromeParts | null) {
  const register = useContext(Registry);
  useEffect(() => {
    register?.(key, parts);
  });
  useEffect(
    () => () => {
      register?.(key, null);
    },
    [register, key],
  );
}
