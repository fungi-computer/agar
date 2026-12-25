/**
 * One notice model, run per document: each App keeps a `NoticeCenter` for its
 * own toasts and bell, and the desktop keeps one for desktop notices. An App
 * reports `NoticeInput` through `app.ui.notify`; a center decides dedupe,
 * muting, rate, history, read state and action routing. A center has no React
 * and no toast engine: a view draws `snapshot().live` as toasts and
 * `snapshot().entries` as the menu, and reports closes back.
 */
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import { failureCause, typedFailureCause } from "./errors.js";

/** The longest notice title: what happened, no trailing period. */
export const NOTICE_TITLE_MAX = 120;
/** The longest notice cause: why it happened, stated once. */
export const NOTICE_CAUSE_MAX = 200;
/** The longest support reference. */
export const NOTICE_REFERENCE_MAX = 64;
/** The longest App-scoped notice key or action id. */
export const NOTICE_KEY_MAX = 64;
/** The most actions one notice offers. */
export const NOTICE_ACTIONS_MAX = 3;
/** The longest action label. */
export const NOTICE_ACTION_LABEL_MAX = 24;

/** How a notice reads: `progress` is work in flight, settled by updating its key. */
export type NoticeTone = "error" | "warning" | "success" | "info" | "progress";

/**
 * Who hears it. A notice stays in the App's own toasts and bell by default;
 * `desktop` also sends it to the desktop's notices, for what matters when the
 * App is not in front: a long job that finished or failed, or an action the
 * person must take.
 */
export type NoticeReach = "app" | "desktop";

/** One button on a notice. The first action is the primary one. */
export type NoticeAction = Readonly<{ id: string; label: string }>;

/** What an App asks its host to tell the person. */
export type NoticeInput = Readonly<{
  tone: NoticeTone;
  /** What happened, with no trailing period. */
  title: string;
  /** Why it happened, once. */
  cause?: string;
  /** A support reference, shown small and copyable. */
  reference?: string;
  /** App-scoped identity: the same key updates the notice in place. */
  key?: string;
  /** Up to three buttons; they require a key so the App can tell which notice. */
  actions?: readonly NoticeAction[];
  /** Defaults to `app`; see {@link NoticeReach}. */
  reach?: NoticeReach;
}>;

/** The person used one notice action; routed back to the App that raised it. */
export type NoticeActivation = Readonly<{ key: string; actionId: string }>;

const referenceOwnerSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  ref: Schema.optional(Schema.String),
});

type NoticeDraft = { -readonly [K in keyof NoticeInput]: NoticeInput[K] };

/**
 * The key of an App's "the file could not be opened" notice. The desktop clears
 * it from the App that asked once that App's file does open.
 */
export const FILE_HANDOFF_NOTICE_KEY = "file-handoff";

/** What a builder may add to a notice it makes. */
export type NoticeExtra = Readonly<{
  key?: string;
  actions?: readonly NoticeAction[];
  reach?: NoticeReach;
}>;

function finish(draft: NoticeDraft, extra: NoticeExtra): NoticeInput {
  if (extra.key !== undefined) draft.key = extra.key;
  if (extra.actions !== undefined) draft.actions = extra.actions;
  if (extra.reach !== undefined) draft.reach = extra.reach;
  return draft;
}

/**
 * A failed call as a notice: `what` is the title, the cause comes from
 * {@link failureCause} with the log reference lifted out into `reference`, so
 * the words never say "(ref …)" twice.
 */
export function failureNotice(
  what: string,
  cause: unknown,
  extra: NoticeExtra = {},
): NoticeInput {
  const ref = Option.getOrUndefined(
    Option.map(
      Schema.decodeUnknownOption(referenceOwnerSchema)(cause),
      (described) => described.ref,
    ),
  );
  const hasRef = ref !== undefined && ref !== "";
  const phrase = failureCause(cause, hasRef ? "separate" : "inline");
  // failureCause may end in an ellipsis past its own bound, so bound it again.
  const draft: NoticeDraft = {
    tone: "error",
    title: within(what, NOTICE_TITLE_MAX),
    cause: within(phrase, NOTICE_CAUSE_MAX),
  };
  if (hasRef) draft.reference = within(ref, NOTICE_REFERENCE_MAX);
  return finish(draft, extra);
}

/**
 * A failed call as a notice for an App whose host may put private text in an
 * untyped error, as `typedFailureMessage` words it. The title and the
 * cause stay separate fields, so a name with a colon in it is never split.
 * `after` is one sentence the App adds after the cause, such as what it kept.
 */
export function typedFailureNotice(
  what: string,
  cause: unknown,
  extra: NoticeExtra & Readonly<{ after?: string }> = {},
): NoticeInput {
  const stated = typedFailureCause(cause);
  // The cause reads as its own sentence under the title.
  const why = `${stated.charAt(0).toUpperCase()}${stated.slice(1)}.`;
  return finish(
    {
      tone: "error",
      title: within(what, NOTICE_TITLE_MAX),
      cause: within(
        extra.after === undefined ? why : `${why} ${extra.after}`,
        NOTICE_CAUSE_MAX,
      ),
    },
    extra,
  );
}

/** Where to cut a text over `max`: between words, unless that loses half. */
function cutBefore(text: string, max: number): number {
  const space = text.lastIndexOf(" ", max - 1);
  return space > max / 2 ? space : max - 1;
}

/** Shorten to a bound with an ellipsis. */
function within(text: string, max: number): string {
  return text.length <= max
    ? text
    : `${text.slice(0, cutBefore(text, max)).trimEnd()}…`;
}

/**
 * A plain sentence as a notice, for a caller that has words and no separate
 * cause. A sentence longer than a title keeps all of its words: the head is
 * the title and the rest the cause. Prefer {@link failureNotice} or
 * {@link typedFailureNotice} when you have the failure itself.
 */
export function messageNotice(
  message: string,
  tone: NoticeTone = "info",
  extra: NoticeExtra = {},
): NoticeInput {
  if (message.length <= NOTICE_TITLE_MAX)
    return finish({ tone, title: message }, extra);
  const draft: NoticeDraft = {
    tone,
    title: within(message, NOTICE_TITLE_MAX),
  };
  const rest = message.slice(cutBefore(message, NOTICE_TITLE_MAX)).trim();
  if (rest !== "") draft.cause = within(rest, NOTICE_CAUSE_MAX);
  return finish(draft, extra);
}

/** One line for a host that cannot draw the parts: "Title: cause (ref X)". */
export function noticeLine(notice: NoticeInput | LiveNotice): string {
  const cause = notice.cause === undefined ? "" : `: ${notice.cause}`;
  const reference =
    notice.reference === undefined ? "" : ` (ref ${notice.reference})`;
  return `${notice.title}${cause}${reference}`;
}

/** Who raised notices, as the host verified it; an App never supplies this. */
export type NoticeSourceInfo = Readonly<{
  /** Stable for the source's life: a window id, "desktop" or "hub". */
  id: string;
  /** The App's verified display name, or "Desktop". */
  label: string;
  icon?: string | undefined;
}>;

/** One row of history. */
export type NoticeEntry = Readonly<{
  id: string;
  sourceId: string;
  sourceLabel: string;
  sourceIcon?: string | undefined;
  key?: string | undefined;
  tone: NoticeTone;
  title: string;
  cause?: string | undefined;
  reference?: string | undefined;
  actions: readonly NoticeAction[];
  /** How many times this identity was raised with the same words. */
  count: number;
  /** When it was last raised, from the center's clock. */
  raisedAt: number;
  read: boolean;
  /** The App cleared it: shown as resolved, with no live actions. */
  resolved: boolean;
  /** Its source closed: actions no longer reach anyone ("App closed"). */
  inert: boolean;
}>;

/** One toast to show right now. */
export type LiveNotice = Readonly<{
  entryId: string;
  sourceLabel: string;
  sourceIcon?: string | undefined;
  tone: NoticeTone;
  title: string;
  cause?: string | undefined;
  reference?: string | undefined;
  actions: readonly NoticeAction[];
  count: number;
  /** Milliseconds until it closes itself; null while it waits for the person. */
  lifetimeMs: number | null;
  /** Bumps when the toast should be announced again (tone escalated, text changed). */
  announce: number;
}>;

/** The bell's dot: absent when everything is read. */
export type NoticeDotTone = "error" | "warning" | "success" | "neutral";

/** Everything a view needs, replaced as a whole on every change. */
export type NoticeSnapshot = Readonly<{
  /** Newest first, at most {@link NOTICE_HISTORY_MAX}. */
  entries: readonly NoticeEntry[];
  live: readonly LiveNotice[];
  unread: number;
  dotTone: NoticeDotTone | null;
  /** A progress notice is live. */
  busy: boolean;
  rendererAttached: boolean;
}>;

/** How many entries the center remembers. */
export const NOTICE_HISTORY_MAX = 50;
/** After a toast closes, the same notice raised again stays menu-only this long. */
export const NOTICE_MUTE_MS = 60_000;
/** By default, the most new toasts one source may raise within {@link NOTICE_RATE_WINDOW_MS}. */
export const NOTICE_RATE_MAX = 3;
/** The window over which {@link NOTICE_RATE_MAX} counts. */
export const NOTICE_RATE_WINDOW_MS = 10_000;

/** How many toasts one source may raise in a window of time. */
export type NoticeRate = Readonly<{ max: number; windowMs: number }>;

/** What a desktop center allows one App to bring to the desktop: one per 30 seconds. */
export const NOTICE_DESKTOP_RATE: NoticeRate = Object.freeze({
  max: 1,
  windowMs: 30_000,
});

/** A source's handle: what one App window, the desktop or the Hub raises through. */
export type NoticeSource = Readonly<{
  /**
   * Raise a notice, or update the one with the same identity. Returns the
   * toast to draw now, or undefined when the notice is menu-only (muted or
   * over the rate).
   */
  report(input: NoticeInput): LiveNotice | undefined;
  /** Resolve the notice under this key. */
  clear(key: string): void;
  /** Close its toasts and make its history actions inert; history stays. */
  dispose(): void;
}>;

/** The host's one notice owner for a document. */
export type NoticeCenter = Readonly<{
  /** Register who raises notices; `onAction` hears the person's use of an action. */
  source(
    info: NoticeSourceInfo,
    onAction: (activation: NoticeActivation) => void,
    rate?: NoticeRate,
  ): NoticeSource;
  /** Hear every change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** The current state; the same object until something changes. */
  snapshot(): NoticeSnapshot;
  /** Use an action; false when the entry is resolved, inert or lacks it. */
  act(entryId: string, actionId: string): boolean;
  /** The person closed the toast: marks it read and starts the mute. */
  dismiss(entryId: string): void;
  /** The toast ran out its lifetime: starts the mute, stays unread. */
  expire(entryId: string): void;
  /** The person opened the menu: every row is read. */
  markAllRead(): void;
  /** Drop history rows; a row whose toast is still on screen stays. */
  clearHistory(): void;
  /** Exactly one toast renderer at a time; detach before attaching another. */
  attachRenderer(): () => void;
}>;

const defaultRate: NoticeRate = {
  max: NOTICE_RATE_MAX,
  windowMs: NOTICE_RATE_WINDOW_MS,
};

const tonePriority = {
  progress: 0,
  info: 1,
  success: 1,
  warning: 2,
  error: 3,
} satisfies Record<NoticeTone, number>;

const lifetimeMs = {
  progress: 0,
  info: 4_000,
  success: 4_000,
  warning: 6_000,
  error: 8_000,
} satisfies Record<NoticeTone, number>;

const dotOrder: readonly NoticeDotTone[] = [
  "error",
  "warning",
  "success",
  "neutral",
];

function dotFor(tone: NoticeTone): NoticeDotTone {
  if (tone === "error" || tone === "warning" || tone === "success") return tone;
  return "neutral";
}

type EntryState = {
  entry: NoticeEntry;
  /** Position in raise order; larger is newer. */
  sequence: number;
  /** Set while a toast for it is live. */
  live: { announce: number } | undefined;
  /** No new toast before this time, unless escalated or an action was used. */
  mutedUntil: number;
  actionUsed: boolean;
};

type SourceState = {
  readonly info: NoticeSourceInfo;
  readonly onAction: (activation: NoticeActivation) => void;
  readonly rate: NoticeRate;
  disposed: boolean;
  /** When this source's recent new toasts were raised. */
  readonly toastTimes: number[];
};

function keyedId(sourceId: string, key: string): string {
  return `${sourceId}\u0000k\u0000${key}`;
}

function identityOf(sourceId: string, input: NoticeInput) {
  if (input.key !== undefined)
    return { id: keyedId(sourceId, input.key), key: input.key };
  return {
    id: `${sourceId}\u0000t\u0000${input.tone}\u0000${input.title}\u0000${input.cause ?? ""}`,
    key: undefined,
  };
}

/** Build the one notice owner for a document. `now` is injectable for laws. */
export function createNoticeCenter(
  options: Readonly<{ now?: () => number }> = {},
): NoticeCenter {
  const clock = options.now ?? Date.now;
  const sources = new Map<string, SourceState>();
  const states = new Map<string, EntryState>();
  const listeners = new Set<() => void>();
  let sequence = 0;
  let rendererAttached = false;
  let current: NoticeSnapshot | undefined;

  const changed = () => {
    current = undefined;
    for (const listener of listeners) listener();
  };

  const liveOf = (state: EntryState | undefined): LiveNotice | undefined => {
    if (state?.live === undefined) return undefined;
    const entry = state.entry;
    return {
      entryId: entry.id,
      sourceLabel: entry.sourceLabel,
      sourceIcon: entry.sourceIcon,
      tone: entry.tone,
      title: entry.title,
      cause: entry.cause,
      reference: entry.reference,
      actions: entry.actions,
      count: entry.count,
      lifetimeMs:
        entry.tone === "progress" || entry.actions.length > 0
          ? null
          : lifetimeMs[entry.tone],
      announce: state.live.announce,
    };
  };

  const build = (): NoticeSnapshot => {
    const ordered = [...states.values()].sort(
      (left, right) => right.sequence - left.sequence,
    );
    const entries = ordered.map((state) => state.entry);
    const live = ordered.flatMap((state) => {
      const toast = liveOf(state);
      return toast === undefined ? [] : [toast];
    });
    const unreadEntries = entries.filter((entry) => !entry.read);
    const dots = new Set(unreadEntries.map((entry) => dotFor(entry.tone)));
    return Object.freeze({
      entries: Object.freeze(entries),
      live: Object.freeze(live),
      unread: unreadEntries.length,
      dotTone: dotOrder.find((tone) => dots.has(tone)) ?? null,
      busy: live.some((toast) => toast.tone === "progress"),
      rendererAttached,
    });
  };

  const patch = (state: EntryState, next: Partial<NoticeEntry>) => {
    state.entry = Object.freeze({ ...state.entry, ...next });
  };

  const trim = () => {
    if (states.size <= NOTICE_HISTORY_MAX) return;
    const oldest = [...states.values()].sort(
      (left, right) => left.sequence - right.sequence,
    );
    for (const state of oldest.slice(0, states.size - NOTICE_HISTORY_MAX))
      states.delete(state.entry.id);
  };

  const mayToast = (source: SourceState, at: number): boolean => {
    const recent = source.toastTimes.filter(
      (time) => at - time < source.rate.windowMs,
    );
    source.toastTimes.length = 0;
    source.toastTimes.push(...recent);
    return recent.length < source.rate.max;
  };

  const report = (
    source: SourceState,
    raw: NoticeInput,
  ): LiveNotice | undefined => {
    if (source.disposed) return undefined;
    const at = clock();
    const actions =
      raw.key === undefined ? [] : Object.freeze([...(raw.actions ?? [])]);
    const { id, key } = identityOf(source.info.id, raw);
    const existing = states.get(id);
    const entryFor = (count: number): NoticeEntry =>
      Object.freeze({
        id,
        sourceId: source.info.id,
        sourceLabel: source.info.label,
        sourceIcon: source.info.icon,
        key,
        tone: raw.tone,
        title: raw.title,
        cause: raw.cause,
        reference: raw.reference,
        actions,
        count,
        raisedAt: at,
        read: false,
        resolved: false,
        inert: false,
      });
    sequence += 1;
    if (existing === undefined) {
      const toasts = mayToast(source, at);
      if (toasts) source.toastTimes.push(at);
      states.set(id, {
        entry: entryFor(1),
        sequence,
        live: toasts ? { announce: 0 } : undefined,
        mutedUntil: 0,
        actionUsed: false,
      });
      trim();
      changed();
      return liveOf(states.get(id));
    }
    const previous = existing.entry;
    const same =
      previous.tone === raw.tone &&
      previous.title === raw.title &&
      previous.cause === raw.cause &&
      previous.reference === raw.reference;
    const escalated = tonePriority[raw.tone] > tonePriority[previous.tone];
    const wasResolved = previous.resolved;
    existing.entry = entryFor(same && !wasResolved ? previous.count + 1 : 1);
    existing.sequence = sequence;
    if (existing.live !== undefined) {
      // Still on screen: update in place and speak again only when it matters.
      if (escalated || !same || wasResolved)
        existing.live = { announce: existing.live.announce + 1 };
    } else {
      const muted = at < existing.mutedUntil;
      if (
        (!muted || escalated || existing.actionUsed) &&
        mayToast(source, at)
      ) {
        source.toastTimes.push(at);
        existing.live = { announce: 0 };
        existing.mutedUntil = 0;
      }
    }
    existing.actionUsed = false;
    changed();
    return liveOf(existing);
  };

  const clear = (source: SourceState, key: string) => {
    const state = states.get(keyedId(source.info.id, key));
    if (state === undefined || state.entry.resolved) return;
    state.live = undefined;
    state.mutedUntil = 0;
    state.actionUsed = false;
    patch(state, { resolved: true, read: true });
    changed();
  };

  const closeToast = (entryId: string, read: boolean) => {
    const state = states.get(entryId);
    if (state?.live === undefined) return;
    state.live = undefined;
    state.mutedUntil = clock() + NOTICE_MUTE_MS;
    if (read) patch(state, { read: true });
    changed();
  };

  return Object.freeze({
    source(info, onAction, rate = defaultRate) {
      const existing = sources.get(info.id);
      if (existing !== undefined && !existing.disposed)
        throw new Error(`Notice source "${info.id}" is already registered`);
      const state: SourceState = {
        info,
        onAction,
        rate,
        disposed: false,
        toastTimes: [],
      };
      sources.set(info.id, state);
      return Object.freeze({
        report: (input: NoticeInput) => report(state, input),
        clear: (key: string) => {
          clear(state, key);
        },
        dispose: () => {
          if (state.disposed) return;
          state.disposed = true;
          for (const entry of states.values()) {
            if (entry.entry.sourceId !== info.id) continue;
            entry.live = undefined;
            patch(entry, { inert: true });
          }
          changed();
        },
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot() {
      current ??= build();
      return current;
    },
    act(entryId, actionId) {
      const state = states.get(entryId);
      if (state === undefined) return false;
      const { entry } = state;
      const source = sources.get(entry.sourceId);
      if (
        entry.resolved ||
        entry.inert ||
        entry.key === undefined ||
        source === undefined ||
        source.disposed ||
        !entry.actions.some((action) => action.id === actionId)
      )
        return false;
      // The person acted: the notice is read, its toast is done, and if the
      // action fails again the next raise must speak despite the mute.
      state.live = undefined;
      state.actionUsed = true;
      patch(state, { read: true });
      changed();
      source.onAction({ key: entry.key, actionId });
      return true;
    },
    dismiss(entryId) {
      closeToast(entryId, true);
    },
    expire(entryId) {
      closeToast(entryId, false);
    },
    markAllRead() {
      let any = false;
      for (const state of states.values()) {
        if (state.entry.read) continue;
        patch(state, { read: true });
        any = true;
      }
      if (any) changed();
    },
    clearHistory() {
      // A toast still on screen keeps its row until it closes.
      for (const [id, state] of states)
        if (state.live === undefined) states.delete(id);
      changed();
    },
    attachRenderer() {
      if (rendererAttached)
        throw new Error("A notice renderer is already attached");
      rendererAttached = true;
      changed();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        rendererAttached = false;
        changed();
      };
    },
  });
}

/** One App's door to the desktop's toasts. */
export type DesktopNoticeDoor = Readonly<{
  /**
   * Report a desktop-reach notice. Returns the toast to draw now. An error or
   * warning is always returned: repeats of the same one come back with a
   * higher `count`, so the host updates one toast instead of dropping it. Only
   * success, info and progress notices can come back undefined, when the App
   * is over its rate to the desktop or the notice is muted.
   */
  report(notice: NoticeInput): LiveNotice | undefined;
  /**
   * Resolve the notice under this key: its row stays as resolved, and the
   * returned id names the toast to take down.
   */
  clear(key: string): string;
  /** Close the door when its window closes; asking for the id again opens a new one. */
  dispose(): void;
}>;

/** A host's door for App notices that reach the desktop. */
export type DesktopNotices = Readonly<{
  /**
   * The desktop's notice history. Every notice that reaches a door lands here,
   * errors and warnings included, whether or not a toast was drawn for it.
   */
  center: NoticeCenter;
  /**
   * One App's door, stamped with the name and icon the host knows for it and
   * limited to {@link NOTICE_DESKTOP_RATE} for success, info and progress.
   * Asking again for the same id gives the same door with the newest label and
   * icon. `onAction` hears the person's use of an action on one of this door's
   * notices; it is read when the door is first opened.
   */
  app(
    info: NoticeSourceInfo,
    onAction?: (activation: NoticeActivation) => void,
  ): DesktopNoticeDoor;
}>;

/**
 * The shared gate every host puts between an App's desktop-reach notices and
 * its toast. It stamps who sent each one from the host's own knowledge, never
 * from the App's text, limits chatty success, info and progress notices per
 * App, and never drops an error or warning. The host draws what `report`
 * returns with its own toast surface.
 *
 * This is the N0 scope: desktop notices are draw-only. Routing a desktop
 * action back to its App and resolving a desktop notice with `clearNotice`
 * are not wired at any host yet; the desktop center that does so arrives with
 * the desktop lane (N2).
 */
export function createDesktopNotices(
  options: Readonly<{ now?: () => number }> = {},
): DesktopNotices {
  const clock = options.now ?? Date.now;
  const center = createNoticeCenter(options);
  const doors = new Map<string, DesktopNoticeDoor>();
  const infos = new Map<string, NoticeSourceInfo>();
  return Object.freeze({
    center,
    app(info, onAction = () => undefined) {
      infos.set(info.id, info);
      const known = doors.get(info.id);
      if (known !== undefined) return known;
      const source = center.source(info, onAction, NOTICE_DESKTOP_RATE);
      // Repeats of an error or warning, counted so the host can show one toast.
      const repeats = new Map<string, number>();
      // When this App's recent new problems were given their own toast.
      const stamps: number[] = [];
      // Problems past the burst, folded into one toast that counts them.
      let overflow = 0;
      let overflowTone: "error" | "warning" = "warning";
      const stamped = (live: LiveNotice): LiveNotice => {
        const current = infos.get(info.id) ?? info;
        return {
          ...live,
          sourceLabel: current.label,
          sourceIcon: current.icon,
        };
      };
      const door = Object.freeze({
        report(notice: NoticeInput): LiveNotice | undefined {
          // Everything lands in the history, whatever happens to its toast.
          const live = source.report(notice);
          if (notice.tone !== "error" && notice.tone !== "warning") {
            // The host's toast owns its own lifetime; closing it here starts the mute.
            if (live === undefined) return undefined;
            center.expire(live.entryId);
            return stamped(live);
          }
          const identity = `${notice.key ?? ""}\u0000${notice.tone}\u0000${notice.title}\u0000${notice.cause ?? ""}`;
          const known = repeats.get(identity);
          if (known === undefined) {
            const now = clock();
            const recent = stamps.filter(
              (time) => now - time < NOTICE_RATE_WINDOW_MS,
            );
            stamps.length = 0;
            stamps.push(...recent);
            if (stamps.length === 0) overflow = 0;
            if (stamps.length >= NOTICE_RATE_MAX) {
              // Never dropped: counted in one toast for the App.
              overflow += 1;
              if (notice.tone === "error") overflowTone = "error";
              return stamped({
                entryId: `${info.id}\u0000overflow`,
                sourceLabel: info.label,
                sourceIcon: info.icon,
                tone: overflowTone,
                title: `${String(overflow)} more ${overflow === 1 ? "problem" : "problems"}`,
                cause: undefined,
                reference: undefined,
                actions: [],
                count: overflow,
                lifetimeMs: lifetimeMs[overflowTone],
                announce: overflow - 1,
              });
            }
            stamps.push(now);
            if (stamps.length === 1) overflowTone = "warning";
          }
          if (repeats.size >= NOTICE_HISTORY_MAX && known === undefined)
            repeats.clear();
          const count = (known ?? 0) + 1;
          repeats.set(identity, count);
          const actions =
            notice.key === undefined ? [] : (notice.actions ?? []);
          return stamped({
            entryId: identityOf(info.id, notice).id,
            sourceLabel: info.label,
            sourceIcon: info.icon,
            tone: notice.tone,
            title: notice.title,
            cause: notice.cause,
            reference: notice.reference,
            actions,
            count,
            lifetimeMs: actions.length > 0 ? null : lifetimeMs[notice.tone],
            announce: count - 1,
          });
        },
        clear(key: string) {
          source.clear(key);
          // The thing it reported is fixed, so a later failure counts afresh.
          for (const identity of repeats.keys())
            if (identity.startsWith(`${key}\u0000`)) repeats.delete(identity);
          return keyedId(info.id, key);
        },
        dispose() {
          source.dispose();
          doors.delete(info.id);
          infos.delete(info.id);
          repeats.clear();
          stamps.length = 0;
        },
      });
      doors.set(info.id, door);
      return door;
    },
  });
}
