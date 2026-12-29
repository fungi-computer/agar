import {
  APP_NAVIGATION_CRUMBS_MAX,
  APP_NAVIGATION_LABEL_MAX,
  APP_NAVIGATION_MENU_MAX,
  APP_NAVIGATION_SIBLINGS_MAX,
  APP_NAVIGATION_STATUS_MAX,
  type AppCrumb,
  type AppHeaderCommand,
  type AppHeaderStatus,
} from "../window.js";

/**
 * A host refuses a whole report when any one list or label is past its room, and
 * then keeps showing the last one. These fit what every part of an App
 * contributed into those limits before it is sent.
 */

const fitLabel = (label: string): string =>
  label.length <= APP_NAVIGATION_LABEL_MAX
    ? label
    : `${label.slice(0, APP_NAVIGATION_LABEL_MAX - 1)}…`;

const labelled = <T extends { label: string }>(item: T): T => ({
  ...item,
  label: fitLabel(item.label),
});

/** The first of each id: a repeat would make the report ambiguous. */
function unique<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

const urgency = (item: AppHeaderStatus): number =>
  item.tone === "error" ? 2 : item.tone === "warning" ? 1 : 0;

/**
 * Past the host's room, the most urgent states keep their own place, so a
 * failure is never the one left out, and the rest read as one.
 */
export function fitStatus(
  status: readonly AppHeaderStatus[],
): AppHeaderStatus[] {
  const all = unique(status).map(labelled);
  if (all.length <= APP_NAVIGATION_STATUS_MAX) return all;
  const kept = new Set(
    [...all]
      .sort((left, right) => urgency(right) - urgency(left))
      .slice(0, APP_NAVIGATION_STATUS_MAX - 1),
  );
  const rest = all.filter((item) => !kept.has(item));
  const tone = [...rest].sort(
    (left, right) => urgency(right) - urgency(left),
  )[0]?.tone;
  const merged: AppHeaderStatus = {
    id: "more-status",
    label: fitLabel(rest.map((item) => item.label).join(" · ")),
  };
  return [
    ...all.filter((item) => kept.has(item)),
    tone === undefined ? merged : { ...merged, tone },
  ];
}

/** Past the menu's room, commands that would do nothing leave first. */
export function fitMenu<T extends AppHeaderCommand>(
  menu: readonly T[],
  primary: readonly T[],
): T[] {
  const taken = new Set(primary.map((item) => item.id));
  const all = unique(menu.filter((item) => !taken.has(item.id)));
  let over = all.length - APP_NAVIGATION_MENU_MAX;
  const idle = new Set(
    [...all]
      .reverse()
      .filter((item) => item.disabled === true)
      .slice(0, Math.max(0, over)),
  );
  over -= idle.size;
  const usable = all.filter((item) => !idle.has(item));
  return usable.slice(0, usable.length - Math.max(0, over)).map(labelled);
}

export const fitCommands = <T extends AppHeaderCommand>(
  commands: readonly T[],
): T[] => unique(commands).map(labelled);

/** A long path keeps its start and its end; a long switcher keeps the current. */
export function fitCrumbs<T extends AppCrumb>(crumbs: readonly T[]): T[] {
  const all = unique(crumbs);
  const path =
    all.length <= APP_NAVIGATION_CRUMBS_MAX
      ? all
      : [...all.slice(0, 1), ...all.slice(1 - APP_NAVIGATION_CRUMBS_MAX)];
  return path.map((crumb) => {
    if (crumb.siblings === undefined) return labelled(crumb);
    const siblings = unique(crumb.siblings);
    const current = siblings.findIndex((item) => item.label === crumb.label);
    const shown = siblings.slice(0, APP_NAVIGATION_SIBLINGS_MAX);
    if (current >= APP_NAVIGATION_SIBLINGS_MAX)
      shown.splice(-1, 1, ...siblings.slice(current, current + 1));
    return labelled({ ...crumb, siblings: shown.map(labelled) });
  });
}
