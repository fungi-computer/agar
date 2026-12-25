import { describe, expect, it, vi } from "vitest";
import { AppError } from "./errors.js";
import { parseLegacyToast, parseNotice } from "./internal/notice.js";
import {
  createNoticeCenter,
  failureNotice,
  createDesktopNotices,
  messageNotice,
  typedFailureNotice,
  NOTICE_CAUSE_MAX,
  NOTICE_TITLE_MAX,
  noticeLine,
  NOTICE_DESKTOP_RATE,
  NOTICE_HISTORY_MAX,
  NOTICE_MUTE_MS,
  NOTICE_RATE_MAX,
  NOTICE_RATE_WINDOW_MS,
  type NoticeActivation,
  type NoticeInput,
} from "./notices.js";

function setup() {
  let time = 1_000_000;
  const center = createNoticeCenter({ now: () => time });
  const actions: NoticeActivation[] = [];
  const source = center.source(
    { id: "w1", label: "Inkcap", icon: "ink" },
    (a) => actions.push(a),
  );
  return {
    center,
    source,
    actions,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const failed = (
  title: string,
  extra: Partial<NoticeInput> = {},
): NoticeInput => ({
  tone: "error",
  title,
  cause: "The network failed",
  ...extra,
});

describe("failureNotice", () => {
  it("lifts the reference out of the cause", () => {
    const cause = new AppError("x", {
      code: "HOST_FAILURE",
      reason: "internal",
      retryable: false,
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    });
    const notice = failureNotice("Couldn't save", cause, { key: "save" });
    expect(notice).toMatchObject({
      tone: "error",
      title: "Couldn't save",
      reference: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
      key: "save",
    });
    expect(notice.cause).not.toContain("a84992eb-a762-42e5-bb8b-0729433ca7fe");
    expect(notice.cause).toBe(
      "The App host hit a bug of its own on this request. That's our bug",
    );
  });

  it("states a plain Error's own message with no reference", () => {
    const notice = failureNotice("Couldn't save", new Error("Disk full."));
    expect(notice).toEqual({
      tone: "error",
      title: "Couldn't save",
      cause: "Disk full",
    });
  });

  it("joins the parts into one line for a host that cannot draw them", () => {
    expect(
      noticeLine({ tone: "error", title: "A", cause: "b", reference: "c" }),
    ).toBe("A: b (ref c)");
    expect(noticeLine({ tone: "info", title: "A" })).toBe("A");
  });
});

describe("bounds", () => {
  it("keeps a failure's long cause and title inside what the wire accepts", () => {
    const notice = failureNotice("w".repeat(300), new Error("c".repeat(400)), {
      reach: "desktop",
    });
    expect(notice.title).toHaveLength(NOTICE_TITLE_MAX);
    expect(notice.cause).toHaveLength(NOTICE_CAUSE_MAX);
    expect(notice.title.endsWith("…")).toBe(true);
    expect(parseNotice(notice)).toEqual(notice);
  });

  it("keeps the cause failureCause itself shortened with its ellipsis", () => {
    const notice = failureNotice("Couldn't save", new Error("c".repeat(250)));
    expect(notice.cause?.length).toBeLessThanOrEqual(NOTICE_CAUSE_MAX);
    expect(parseNotice(notice)).toEqual(notice);
  });

  it("leaves the cause off when the rest of a long sentence is blank", () => {
    const notice = messageNotice(`${"a".repeat(119)}${" ".repeat(10)}`);
    expect(notice).not.toHaveProperty("cause");
    expect(parseNotice(notice)).toEqual(notice);
  });
});

describe("createDesktopNotices", () => {
  it("lets one success or info toast per App through every 30 seconds and stamps the host's own name", () => {
    let time = 0;
    const desktop = createDesktopNotices({ now: () => time });
    const grove = desktop.app({ id: "w1", label: "Grove", icon: "tree" });
    const first = grove.report({ tone: "success", title: "A" });
    expect(first).toMatchObject({ sourceLabel: "Grove", sourceIcon: "tree" });
    expect(grove.report({ tone: "info", title: "B" })).toBeUndefined();
    time = NOTICE_DESKTOP_RATE.windowMs;
    expect(grove.report({ tone: "success", title: "C" })).toBeDefined();
    // Another App has its own allowance.
    expect(
      desktop.app({ id: "w2", label: "Inkcap" }).report({
        tone: "success",
        title: "D",
      }),
    ).toBeDefined();
  });

  it("mutes a repeated success after its toast was drawn and gives one door per id", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Grove" });
    expect(desktop.app({ id: "w1", label: "Grove" })).toBe(door);
    expect(door.report({ tone: "info", title: "A" })).toBeDefined();
    expect(door.report({ tone: "info", title: "A" })).toBeUndefined();
  });

  it("never drops an error or warning, even right after a success or over the rate", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    expect(door.report({ tone: "success", title: "Saved a.md" })).toBeDefined();
    for (const [index, tone] of (["error", "warning"] as const).entries())
      expect(
        door.report({ tone, title: `Problem ${String(index)}` }),
      ).toBeDefined();
  });

  it("gives three distinct errors their own toast in a burst and folds the rest into one counted toast", () => {
    const desktop = createDesktopNotices({ now: () => 1_000 });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    const shown = Array.from({ length: 10 }, (_, index) =>
      door.report({ tone: "error", title: `Problem ${String(index)}` }),
    );
    expect(shown.every((live) => live !== undefined)).toBe(true);
    const own = shown.filter((live) => !live?.entryId.endsWith("overflow"));
    expect(own.map((live) => live?.title)).toEqual([
      "Problem 0",
      "Problem 1",
      "Problem 2",
    ]);
    const last = shown.at(-1);
    expect(last).toMatchObject({
      title: "7 more problems",
      count: 7,
      sourceLabel: "Inkcap",
      tone: "error",
    });
    // The same identity keeps counting on its own toast.
    expect(door.report({ tone: "error", title: "Problem 0" })?.count).toBe(2);
  });

  it("opens a new burst once the window has passed", () => {
    let time = 0;
    const desktop = createDesktopNotices({ now: () => time });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    for (let index = 0; index < 5; index += 1)
      door.report({ tone: "warning", title: `W${String(index)}` });
    time = NOTICE_RATE_WINDOW_MS;
    expect(door.report({ tone: "error", title: "Later" })).toMatchObject({
      title: "Later",
      count: 1,
    });
  });

  it("records every error and warning in the desktop history, newest 50", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    for (let index = 0; index < 60; index += 1)
      door.report({ tone: "error", title: `Problem ${String(index)}` });
    door.report({ tone: "success", title: "Saved" });
    const entries = desktop.center.snapshot().entries;
    expect(entries).toHaveLength(50);
    expect(entries[0]).toMatchObject({ title: "Saved", sourceLabel: "Inkcap" });
    expect(entries[1]).toMatchObject({ title: "Problem 59", tone: "error" });
  });

  it("counts a repeated error on its own toast and in the history", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    const error = {
      tone: "error",
      title: "Couldn't check",
      cause: "Offline",
    } as const;
    expect(door.report(error)?.count).toBe(1);
    expect(door.report(error)?.count).toBe(2);
    expect(desktop.center.snapshot().entries[0]).toMatchObject({ count: 2 });
  });

  it("shows a repeated error again with its count instead of muting it", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Inkcap" });
    const error = {
      tone: "error",
      title: "Couldn't check",
      cause: "Offline",
    } as const;
    expect(door.report(error)?.count).toBe(1);
    expect(door.report(error)?.count).toBe(2);
    expect(door.report({ ...error, cause: "Other" })?.count).toBe(1);
  });

  it("never drops the error a protocol 2 to 4 App sends as a bare toast", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Old App" });
    const saved = parseLegacyToast({ message: "Saved", tone: "success" });
    const failed = parseLegacyToast({
      message: "Couldn't save: Offline",
      tone: "error",
    });
    expect(door.report(saved)).toBeDefined();
    expect(door.report(failed)).toMatchObject({ tone: "error", count: 1 });
    expect(door.report(failed)).toMatchObject({ count: 2 });
  });

  it("takes the newest label and lets a closed window's door be opened again", () => {
    const desktop = createDesktopNotices({ now: () => 0 });
    const door = desktop.app({ id: "w1", label: "Untitled" });
    desktop.app({ id: "w1", label: "Notes" });
    expect(door.report({ tone: "error", title: "A" })?.sourceLabel).toBe(
      "Notes",
    );
    door.dispose();
    const next = desktop.app({ id: "w1", label: "Notes" });
    expect(next).not.toBe(door);
    expect(next.report({ tone: "success", title: "B" })).toBeDefined();
  });
});

describe("messageNotice", () => {
  it("keeps a plain short sentence as the title", () => {
    expect(messageNotice("Saved a.md", "success")).toEqual({
      tone: "success",
      title: "Saved a.md",
    });
  });

  it("keeps all the words of a long sentence with no colon", () => {
    const notice = messageNotice(`${"a".repeat(130)} ${"b".repeat(50)}`);
    expect(notice.title).toHaveLength(120);
    expect(notice.title.endsWith("…")).toBe(true);
    expect(notice.cause).toBe(`${"a".repeat(11)} ${"b".repeat(50)}`);
  });

  it("keeps a long path that follows one short word", () => {
    const notice = messageNotice(`See ${"x".repeat(200)}`);
    expect(notice.title).toBe(`See ${"x".repeat(115)}\u2026`);
    expect(notice.cause).toBe("x".repeat(85));
  });

  it("cuts a long sentence between words, never inside one", () => {
    const sentence =
      "Grove isn't allowed to archive Agents because the App was never approved for it. A Team owner or admin can allow it in the App's permissions.";
    const notice = messageNotice(sentence);
    const head = notice.title.slice(0, -1);
    expect(sentence.startsWith(`${head} `)).toBe(true);
    expect(`${head} ${notice.cause ?? ""}`).toBe(sentence);
  });
});

describe("typedFailureNotice", () => {
  it("keeps the title and the cause apart, even when a file name has a colon", () => {
    const failure = new AppError("Computer operation refused", {
      code: "COMPUTER_MACHINE_UNREACHABLE",
      retryable: false,
    });
    expect(
      typedFailureNotice("Couldn't save a: b.ts", failure, {
        after: "Your edits are still here.",
        reach: "desktop",
      }),
    ).toEqual({
      tone: "error",
      title: "Couldn't save a: b.ts",
      cause:
        "A machine attached to this Computer is offline, so saving could overwrite its newer changes. Reconnect it, then save again. Your edits are still here.",
      reach: "desktop",
    });
  });

  it("never shows an untyped error's own words", () => {
    expect(
      typedFailureNotice("Couldn't save a: b.ts", new Error("/home/me/secret")),
    ).toEqual({
      tone: "error",
      title: "Couldn't save a: b.ts",
      cause: "We don't know why. Try again.",
    });
  });
});

describe("createNoticeCenter", () => {
  it("shows a new notice as a toast and an unread row stamped with its source", () => {
    const { center, source } = setup();
    source.report(failed("Couldn't save"));
    const snap = center.snapshot();
    expect(snap.live).toHaveLength(1);
    expect(snap.live[0]).toMatchObject({
      sourceLabel: "Inkcap",
      sourceIcon: "ink",
      lifetimeMs: 8_000,
    });
    expect(snap.entries[0]).toMatchObject({ read: false, count: 1 });
    expect(snap.unread).toBe(1);
    expect(snap.dotTone).toBe("error");
  });

  it("gives each tone its lifetime and keeps action and progress notices sticky", () => {
    const { center, source } = setup();
    source.report({ tone: "success", title: "a" });
    source.report({ tone: "warning", title: "b" });
    source.report({ tone: "error", title: "c" });
    const lifetimes = Object.fromEntries(
      center.snapshot().live.map((t) => [t.title, t.lifetimeMs]),
    );
    expect(lifetimes).toEqual({ a: 4_000, b: 6_000, c: 8_000 });
    const second = setup();
    second.source.report({
      tone: "error",
      title: "d",
      key: "d",
      actions: [{ id: "retry", label: "Retry" }],
    });
    second.source.report({ tone: "progress", title: "e" });
    expect(second.center.snapshot().live.map((t) => t.lifetimeMs)).toEqual([
      null,
      null,
    ]);
  });

  it("updates an identical live notice in place and counts it", () => {
    const { center, source } = setup();
    source.report(failed("Couldn't save"));
    source.report(failed("Couldn't save"));
    source.report(failed("Couldn't save"));
    const snap = center.snapshot();
    expect(snap.entries).toHaveLength(1);
    expect(snap.live).toHaveLength(1);
    expect(snap.live[0]?.count).toBe(3);
    expect(snap.live[0]?.announce).toBe(0);
  });

  it("identifies an unkeyed notice by tone, title and cause and a keyed one by key", () => {
    const { center, source } = setup();
    source.report(failed("A"));
    source.report(failed("A", { cause: "Other" }));
    source.report({ tone: "warning", title: "A", cause: "The network failed" });
    expect(center.snapshot().entries).toHaveLength(3);
    source.report({ tone: "info", title: "x", key: "k" });
    source.report({ tone: "info", title: "y", key: "k" });
    expect(center.snapshot().entries).toHaveLength(4);
  });

  it("re-announces a live keyed notice only when its tone escalates or its words change", () => {
    const { center, source } = setup();
    source.report({ tone: "warning", title: "Slow", key: "k" });
    source.report({ tone: "warning", title: "Slow", key: "k" });
    expect(center.snapshot().live[0]?.announce).toBe(0);
    source.report({ tone: "error", title: "Slow", key: "k" });
    expect(center.snapshot().live[0]?.announce).toBe(1);
    source.report({ tone: "error", title: "Down", key: "k" });
    expect(center.snapshot().live[0]?.announce).toBe(2);
    expect(center.snapshot().live[0]?.count).toBe(1);
  });

  it("keeps a repeat of a closed notice menu-only for 60 seconds", () => {
    const { center, source, advance } = setup();
    source.report(failed("A"));
    const id = center.snapshot().entries[0]?.id ?? "";
    center.dismiss(id);
    expect(center.snapshot().live).toHaveLength(0);
    advance(NOTICE_MUTE_MS - 1);
    source.report(failed("A"));
    const muted = center.snapshot();
    expect(muted.live).toHaveLength(0);
    expect(muted.entries[0]).toMatchObject({ count: 2, read: false });
    expect(muted.unread).toBe(1);
    advance(1);
    source.report(failed("A"));
    expect(center.snapshot().live).toHaveLength(1);
  });

  it("mutes after a toast expires as well as after a dismissal", () => {
    const { center, source, advance } = setup();
    source.report(failed("A"));
    const id = center.snapshot().entries[0]?.id ?? "";
    center.expire(id);
    expect(center.snapshot().entries[0]?.read).toBe(false);
    advance(1_000);
    source.report(failed("A"));
    expect(center.snapshot().live).toHaveLength(0);
  });

  it("moves a muted repeat to the top and marks it unread again", () => {
    const { center, source } = setup();
    source.report(failed("A"));
    const first = center.snapshot().entries[0]?.id ?? "";
    center.dismiss(first);
    source.report(failed("B"));
    expect(center.snapshot().entries.map((e) => e.title)).toEqual(["B", "A"]);
    source.report(failed("A"));
    const snap = center.snapshot();
    expect(snap.entries.map((e) => e.title)).toEqual(["A", "B"]);
    expect(snap.entries[0]?.read).toBe(false);
  });

  it("speaks again inside the mute when the tone escalated", () => {
    const { center, source } = setup();
    source.report({ tone: "warning", title: "A", key: "k" });
    center.dismiss(center.snapshot().entries[0]?.id ?? "");
    source.report({ tone: "error", title: "A", key: "k" });
    expect(center.snapshot().live).toHaveLength(1);
  });

  it("speaks again inside the mute when the person used the notice's action", () => {
    const { center, source, actions } = setup();
    const retry = failed("Couldn't save", {
      key: "save",
      actions: [{ id: "retry", label: "Retry" }],
    });
    source.report(retry);
    const id = center.snapshot().entries[0]?.id ?? "";
    expect(center.act(id, "retry")).toBe(true);
    expect(actions).toEqual([{ key: "save", actionId: "retry" }]);
    expect(center.snapshot().live).toHaveLength(0);
    source.report(retry);
    expect(center.snapshot().live).toHaveLength(1);
    // The exception is spent: the next repeat after a plain close is muted.
    center.dismiss(id);
    source.report(retry);
    expect(center.snapshot().live).toHaveLength(0);
  });

  it("allows at most three new toasts per source per ten seconds", () => {
    const { center, source, advance } = setup();
    for (let index = 0; index < NOTICE_RATE_MAX + 2; index += 1)
      source.report(failed(`n${String(index)}`));
    const snap = center.snapshot();
    expect(snap.live).toHaveLength(NOTICE_RATE_MAX);
    expect(snap.entries).toHaveLength(NOTICE_RATE_MAX + 2);
    expect(snap.unread).toBe(NOTICE_RATE_MAX + 2);
    advance(NOTICE_RATE_WINDOW_MS);
    source.report(failed("later"));
    expect(center.snapshot().live).toHaveLength(NOTICE_RATE_MAX + 1);
  });

  it("counts the rate per source and not for in-place updates", () => {
    const { center, source } = setup();
    const other = center.source({ id: "w2", label: "Grove" }, () => undefined);
    for (let index = 0; index < 3; index += 1)
      source.report(failed(`n${String(index)}`));
    for (let index = 0; index < 5; index += 1) source.report(failed("n0"));
    other.report(failed("o"));
    const live = center.snapshot().live;
    expect(live.filter((t) => t.sourceLabel === "Inkcap")).toHaveLength(3);
    expect(live.filter((t) => t.sourceLabel === "Grove")).toHaveLength(1);
  });

  it("lets a center give a source its own rate, as the desktop does for an App", () => {
    const { center, advance } = setup();
    const app = center.source(
      { id: "w9", label: "Grove" },
      () => undefined,
      NOTICE_DESKTOP_RATE,
    );
    app.report(failed("a"));
    app.report(failed("b"));
    expect(center.snapshot().live).toHaveLength(1);
    advance(NOTICE_DESKTOP_RATE.windowMs);
    app.report(failed("c"));
    expect(center.snapshot().live).toHaveLength(2);
  });

  it("keeps the newest fifty entries", () => {
    const { center, source, advance } = setup();
    for (let index = 0; index < NOTICE_HISTORY_MAX + 5; index += 1) {
      source.report(failed(`n${String(index)}`));
      advance(NOTICE_RATE_WINDOW_MS);
    }
    const entries = center.snapshot().entries;
    expect(entries).toHaveLength(NOTICE_HISTORY_MAX);
    expect(entries[0]?.title).toBe(`n${String(NOTICE_HISTORY_MAX + 4)}`);
    expect(entries.at(-1)?.title).toBe("n5");
  });

  it("settles a keyed notice in place: progress to success replaces its row", () => {
    const { center, source } = setup();
    source.report({ tone: "progress", title: "Reconnecting", key: "link" });
    expect(center.snapshot().busy).toBe(true);
    source.report({ tone: "success", title: "Reconnected", key: "link" });
    const snap = center.snapshot();
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0]).toMatchObject({ tone: "success", count: 1 });
    expect(snap.busy).toBe(false);
  });

  it("clear closes the toast and leaves a resolved, read row", () => {
    const { center, source } = setup();
    source.report(
      failed("Couldn't refresh", {
        key: "refresh",
        actions: [{ id: "retry", label: "Retry" }],
      }),
    );
    source.clear("refresh");
    const snap = center.snapshot();
    expect(snap.live).toHaveLength(0);
    expect(snap.entries[0]).toMatchObject({ resolved: true, read: true });
    expect(snap.unread).toBe(0);
    expect(center.act(snap.entries[0]?.id ?? "", "retry")).toBe(false);
    source.clear("absent");
    expect(center.snapshot().entries).toHaveLength(1);
  });

  it("toasts a failure that comes back after it was resolved", () => {
    const { center, source } = setup();
    source.report(failed("Couldn't refresh", { key: "refresh" }));
    center.dismiss(center.snapshot().entries[0]?.id ?? "");
    source.clear("refresh");
    source.report(failed("Couldn't refresh", { key: "refresh" }));
    const snap = center.snapshot();
    expect(snap.live).toHaveLength(1);
    expect(snap.entries[0]).toMatchObject({ resolved: false, count: 1 });
  });

  it("tracks read state through dismissing, acting and opening the menu", () => {
    const { center, source } = setup();
    source.report(failed("A"));
    source.report(failed("B"));
    source.report(failed("C"));
    const [c, b] = center.snapshot().entries;
    expect(center.snapshot().unread).toBe(3);
    center.dismiss(c.id);
    expect(center.snapshot().unread).toBe(2);
    center.expire(b.id);
    expect(center.snapshot().unread).toBe(2);
    center.markAllRead();
    expect(center.snapshot().unread).toBe(0);
    expect(center.snapshot().dotTone).toBeNull();
  });

  it("shows the highest unread tone on the bell", () => {
    const { center, source } = setup();
    source.report({ tone: "info", title: "i" });
    expect(center.snapshot().dotTone).toBe("neutral");
    source.report({ tone: "success", title: "s" });
    expect(center.snapshot().dotTone).toBe("success");
    source.report({ tone: "warning", title: "w" });
    expect(center.snapshot().dotTone).toBe("warning");
    source.report({ tone: "error", title: "e" });
    expect(center.snapshot().dotTone).toBe("error");
    center.markAllRead();
    expect(center.snapshot().dotTone).toBeNull();
  });

  it("drops actions from a notice without a key", () => {
    const { center, source } = setup();
    source.report(failed("A", { actions: [{ id: "retry", label: "Retry" }] }));
    expect(center.snapshot().entries[0]?.actions).toEqual([]);
  });

  it("routes only a declared action of a live, open entry to its own source", () => {
    const { center, source, actions } = setup();
    const other: NoticeActivation[] = [];
    const second = center.source({ id: "w2", label: "Grove" }, (a) =>
      other.push(a),
    );
    source.report(
      failed("A", { key: "k", actions: [{ id: "retry", label: "Retry" }] }),
    );
    second.report(
      failed("B", { key: "k", actions: [{ id: "open", label: "Open" }] }),
    );
    const [grove, ink] = center.snapshot().entries;
    expect(center.act(ink.id, "open")).toBe(false);
    expect(center.act("missing", "retry")).toBe(false);
    expect(center.act(ink.id, "retry")).toBe(true);
    expect(center.act(grove.id, "open")).toBe(true);
    expect(actions).toEqual([{ key: "k", actionId: "retry" }]);
    expect(other).toEqual([{ key: "k", actionId: "open" }]);
  });

  it("closes a disposed source's toasts, keeps its history and makes its actions inert", () => {
    const { center, source, actions } = setup();
    source.report(
      failed("A", { key: "k", actions: [{ id: "retry", label: "Retry" }] }),
    );
    source.dispose();
    const snap = center.snapshot();
    expect(snap.live).toHaveLength(0);
    expect(snap.entries[0]).toMatchObject({ inert: true });
    expect(center.act(snap.entries[0]?.id ?? "", "retry")).toBe(false);
    expect(actions).toEqual([]);
    source.report(failed("after"));
    expect(center.snapshot().entries).toHaveLength(1);
  });

  it("refuses a second live source with the same id and lets a disposed id return", () => {
    const { center, source } = setup();
    expect(() => center.source({ id: "w1", label: "X" }, vi.fn())).toThrow(
      /already registered/u,
    );
    source.dispose();
    const again = center.source({ id: "w1", label: "Inkcap" }, vi.fn());
    again.report(failed("A"));
    expect(center.snapshot().entries[0]?.inert).toBe(false);
  });

  it("allows exactly one renderer at a time", () => {
    const { center } = setup();
    expect(center.snapshot().rendererAttached).toBe(false);
    const detach = center.attachRenderer();
    expect(center.snapshot().rendererAttached).toBe(true);
    expect(() => center.attachRenderer()).toThrow(/already attached/u);
    detach();
    detach();
    expect(center.snapshot().rendererAttached).toBe(false);
    center.attachRenderer()();
  });

  it("clears history but keeps rows whose toast is still on screen", () => {
    const { center, source } = setup();
    source.report(failed("A"));
    source.report(failed("B"));
    center.dismiss(center.snapshot().entries[1]?.id ?? "");
    center.clearHistory();
    expect(center.snapshot().entries.map((e) => e.title)).toEqual(["B"]);
  });

  it("notifies subscribers once per change and keeps snapshots stable between changes", () => {
    const { center, source } = setup();
    const listener = vi.fn();
    const stop = center.subscribe(listener);
    const before = center.snapshot();
    expect(center.snapshot()).toBe(before);
    source.report(failed("A"));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(center.snapshot()).not.toBe(before);
    center.markAllRead();
    center.markAllRead();
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    source.report(failed("B"));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
