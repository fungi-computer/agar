import { RpcTarget } from "@fungi.computer/capnweb";
import { pageFrameSandbox } from "@fungi.computer/puffball/site-host";
import type * as z from "zod";
import { AppError } from "./errors.js";
import { reportCatchFailure } from "./failure.js";
import type { FocusState } from "./lifecycle.js";
import {
  pagePaneSchema,
  pagePlaceSchema,
  pageShowSchema,
  type PageRefusal,
  type PageInsets,
  type PagePane,
  type PagePlace,
  type PageShow,
  type PageViewCapability,
  type ShownPage,
} from "./page-view.js";

export type Refused = Extract<ShownPage, { kind: "refused" }>;

/**
 * The host's own calls behind a shown page; the App sees none of the addresses.
 * A refusal is an answer. A rejection means nobody could be asked.
 */
export type PageViewPort = Readonly<{
  open(
    page: Readonly<{ pageId: string; version: number | null }>,
    signal: AbortSignal,
  ): Promise<
    | Refused
    | Readonly<{
        kind: "open";
        viewId: string;
        url: string;
        title: string;
        version: number | null;
        expiresAt: number;
      }>
  >;
  renew(
    view: Readonly<{ pageId: string; viewId: string }>,
    signal: AbortSignal,
  ): Promise<Refused | Readonly<{ kind: "open"; expiresAt: number }>>;
  close(view: Readonly<{ pageId: string; viewId: string }>): Promise<void>;
}>;

export type PageFrameHostOptions = Readonly<{
  /** The App's own frame. The page's frame shares its slot, and its fate. */
  appFrame: HTMLIFrameElement;
  hostWindow: Window;
  port: PageViewPort;
  /** Hears each time the App says it got or lost the keyboard. */
  onAppFocus?: ((listener: (focus: FocusState) => void) => void) | undefined;
  /** The person went into the page: raise its window. */
  onFocus?: (() => void) | undefined;
  /** One connection of the App; when it ends, the page goes with it. */
  signal: AbortSignal;
}>;

/** A page that has not loaded by then never will; the App says so. */
const loadMs = 20_000;
/** Renewed this long before the view would close. */
const renewAheadMs = 60_000;
const retryMs = 10_000;
/** The browser tells a parent nothing when a frame takes the keyboard. */
const keyboardLookMs = 100;
/** Right after a page took it, when it may well try again. */
const watchfulLookMs = 8;
const pointerEvents = ["pointerover", "pointermove", "pointerdown", "wheel"];
const listen = { capture: true, passive: true };
/** A page that takes the keyboard this often in that time is taken away. */
const robberies = 5;
const robberyMs = 10_000;
/** As long as the App needs at most to find its field again after one. */
const restoreMs = 1_000;
/** Without a pointer that hovers, a lock would cost the person's first touch. */
const touchOnly = "(hover: none)";
/** Where the person may be typing on the desktop itself. */
const typingPlaces =
  "input, textarea, select, [contenteditable], dialog *, [role=dialog], [role=dialog] *, [role=alertdialog], [role=alertdialog] *";

function decode<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new AppError("Invalid page request", {
    code: "INVALID_ARGUMENT",
    retryable: false,
    cause: parsed.error,
  });
}

const replaced = () =>
  new AppError("Another page was opened", {
    code: "CANCELLED",
    retryable: false,
  });

/** The page's address must be a site of its own, away from the desktop. */
function isolatedAddress(address: string, hostWindow: Window): string {
  const url = new URL(address);
  if (
    url.protocol !== "https:" ||
    url.hostname === hostWindow.location.hostname
  )
    throw new AppError("The page's address is not isolated", {
      code: "PROTOCOL",
      retryable: false,
    });
  return url.href;
}

/**
 * Who has the keyboard, for all pages of one App together. A page only gets it
 * when the person goes there: with the pointer, or with Tab, which lands on one
 * of our own stops beside the page. Until then the page is out of Tab's
 * way and under a cover. It can still call `window.focus()`: the browser
 * refuses it where it knows `focus-without-user-activation`, and
 * elsewhere the keyboard goes back at once. A page that keeps doing it ends.
 *
 * On a touch-only device nothing hovers, so there a page is locked only while
 * the person types, on the desktop or in the App; leaving the field costs a tap.
 *
 * Two gaps stay where the browser lacks that policy. Nobody tells us of keys in
 * the App's own fields, so a page that the mouse rests on could take the
 * keyboard from them. And a key pressed in the few milliseconds before the
 * keyboard is back goes to the page.
 */
class KeyboardGuard {
  readonly #hostWindow: Window;
  readonly #onFocus: (() => void) | undefined;
  readonly #appFrame: HTMLIFrameElement;
  readonly #panes = new Set<GuardedPane>();
  /** Whether the App last said that the person types in a field of its own. */
  #appEditing = false;
  /** When a page last took the keyboard from somebody. */
  #robbedAt = 0;
  /** Where the person last went. */
  #place: HTMLElement | null = null;
  #timer: number | undefined;
  /** Where the mouse was last seen; after a key, nobody knows. */
  #mouseAt: string | null = null;

  constructor(options: PageFrameHostOptions) {
    const { appFrame, hostWindow, onAppFocus, onFocus } = options;
    this.#appFrame = appFrame;
    this.#hostWindow = hostWindow;
    this.#onFocus = onFocus;
    onAppFocus?.(({ editing, surface }) => {
      // Losing the keyboard to a page doesn't end what they were typing, nor
      // does getting it back: the App then finds its field a moment later.
      const restoring = Date.now() - this.#robbedAt < restoreMs;
      if (editing || (surface !== null && !restoring))
        this.#appEditing = editing;
      this.look();
    });
  }

  /**
   * Never inside the blur itself: the browser is still moving the keyboard. A
   * focus given back there shows here, while the keys go on to the page.
   */
  readonly #lookAfterBlur = (): void => {
    this.#hostWindow.setTimeout(this.look, 0);
  };

  /**
   * Which page the mouse is on. Firefox tells an element that the mouse left as
   * soon as it goes into the frame inside it, so what it is over now decides. A
   * finger rests nowhere: its tap on the cover opens the page.
   *
   * A cover that appears under a resting mouse is reported just like a mouse
   * that came to it. So only one that moved, pressed or scrolled goes in.
   * It costs a click: who typed and then presses without any move opens the page
   * with that press, and reaches what is under the mouse with the next.
   */
  readonly #pointer = (event: Event): void => {
    if (event instanceof PointerEvent && event.pointerType === "touch") return;
    const over = event.target instanceof Node ? event.target : null;
    let went = event.type === "pointerdown" || event.type === "wheel";
    if (event instanceof MouseEvent) {
      const at = `${String(event.clientX)},${String(event.clientY)}`;
      went ||= this.#mouseAt !== null && this.#mouseAt !== at;
      this.#mouseAt = at;
    }
    for (const pane of this.#panes)
      pane.pointed = pane.box.contains(over) && (went || pane.pointed);
    this.look();
  };

  /** Keys here mean a mouse on a page only rests; its next move counts again. */
  readonly #keys = (): void => {
    for (const pane of this.#panes) pane.pointed = false;
    this.#mouseAt = null;
    this.look();
  };

  readonly look = (): void => {
    const { document } = this.#hostWindow;
    const { activeElement } = document;
    const active = activeElement instanceof HTMLElement ? activeElement : null;
    const pane = [...this.#panes].find(({ frame }) => frame === active);
    if (pane === undefined) {
      this.#place = active;
    } else if (active !== this.#place) {
      if (this.#mayEnter(pane)) {
        this.#place = active;
        this.#onFocus?.();
      } else {
        // Another page has lost its field by now, so nothing is given back to
        // it: with the desktop, the next grab is seen for certain.
        if ([...this.#panes].some(({ frame }) => frame === this.#place))
          this.#place = null;
        if (this.#place !== null) giveKeyboard(this.#place);
        // With nowhere to give it back to, at least the page is without it.
        if (document.activeElement === active) pane.frame.blur();
        this.#robbed(pane);
        // It may have fought back until it was gone; now nobody can.
        if (!this.#panes.has(pane) && this.#place !== null)
          giveKeyboard(this.#place);
      }
    }
    for (const each of this.#panes) this.#lock(each, !this.#mayHave(each));
  };

  /** Moving from one frame to another tells the desktop nothing either. */
  readonly #lookOften = (): void => {
    this.look();
    if (this.#panes.size > 0 && Date.now() - this.#robbedAt < restoreMs)
      this.#hostWindow.setTimeout(this.#lookOften, watchfulLookMs);
  };

  watch(pane: GuardedPane, signal: AbortSignal): void {
    const { cover, stops } = pane;
    const enter = () => {
      pane.invited = true;
      this.#lock(pane, false);
      giveKeyboard(pane.frame);
      this.look();
      pane.invited = false;
    };
    for (const stop of stops) stop.addEventListener("focus", enter, { signal });
    // A finger leaves as it lifts, so the tap itself has to open the page.
    cover.addEventListener("click", enter, { signal });
    if (this.#panes.size === 0) {
      this.#hostWindow.addEventListener("blur", this.#lookAfterBlur);
      this.#hostWindow.addEventListener("keydown", this.#keys, true);
      for (const seen of pointerEvents)
        this.#hostWindow.addEventListener(seen, this.#pointer, listen);
      this.#hostWindow.addEventListener("focusin", this.look);
      this.#timer = this.#hostWindow.setInterval(this.look, keyboardLookMs);
    }
    this.#panes.add(pane);
    signal.addEventListener("abort", () => {
      this.#panes.delete(pane);
      if (this.#panes.size > 0) return;
      this.#hostWindow.removeEventListener("blur", this.#lookAfterBlur);
      this.#hostWindow.removeEventListener("keydown", this.#keys, true);
      for (const seen of pointerEvents)
        this.#hostWindow.removeEventListener(seen, this.#pointer, listen);
      this.#hostWindow.removeEventListener("focusin", this.look);
      this.#hostWindow.clearInterval(this.#timer);
    });
    this.look();
  }

  get #touch(): boolean {
    return this.#hostWindow.matchMedia(touchOnly).matches;
  }

  #robbed(pane: GuardedPane): void {
    const now = Date.now();
    if (now - this.#robbedAt >= restoreMs)
      this.#hostWindow.setTimeout(this.#lookOften, watchfulLookMs);
    this.#robbedAt = now;
    pane.robberies = [
      ...pane.robberies.filter((at) => now - at < robberyMs),
      now,
    ];
    if (pane.robberies.length >= robberies) pane.evict();
  }

  /** Whether the person themself just went into this page. */
  #mayEnter(pane: GuardedPane): boolean {
    if (pane.pointed || pane.invited) return true;
    return (
      this.#touch &&
      this.#hostWindow.navigator.userActivation.isActive &&
      !this.#typing()
    );
  }

  #mayHave(pane: GuardedPane): boolean {
    return (
      pane.frame === this.#place ||
      pane.pointed ||
      pane.invited ||
      (this.#touch && !this.#typing())
    );
  }

  #typing(): boolean {
    return (
      this.#place?.matches(typingPlaces) === true ||
      (this.#place === this.#appFrame && this.#appEditing)
    );
  }

  #lock(pane: GuardedPane, locked: boolean): void {
    // Not `inert`: that stops no page, and Firefox then drops the keyboard.
    const reach = locked ? -1 : 0;
    if (pane.frame.tabIndex !== reach) pane.frame.tabIndex = reach;
    if (pane.cover.hidden === locked) pane.cover.hidden = !locked;
    // Inside the page, Tab goes on to what follows, not to our own stop.
    const tabIndex = pane.frame === this.#place ? -1 : 0;
    for (const stop of pane.stops)
      if (stop.tabIndex !== tabIndex) stop.tabIndex = tabIndex;
  }
}

/**
 * Into a frame by its window: Chromium goes on naming a frame that was focused
 * as an element, also after the keyboard has moved on to another frame.
 */
function giveKeyboard(place: HTMLElement): void {
  if (place instanceof HTMLIFrameElement) place.contentWindow?.focus();
  // Safari takes a frame's window only from another frame, not from an element.
  if (place.ownerDocument.activeElement !== place)
    place.focus({ preventScroll: true });
}

type GuardedPane = {
  readonly box: HTMLElement;
  readonly frame: HTMLIFrameElement;
  /** Lies over a locked page, so a press never falls through to the App. */
  readonly cover: HTMLElement;
  readonly stops: readonly HTMLElement[];
  readonly evict: () => void;
  pointed: boolean;
  invited: boolean;
  /** When it lately took the keyboard by itself. */
  robberies: readonly number[];
};

/**
 * One page in a frame above the App's. It stays inside the App's own slot, so
 * it moves, clips, stacks, hides and closes with that window and cannot cover
 * another one. It gets no permissions, no origin and no dialogs, and neither
 * the App nor the desktop listens to it. Two pages can send each other
 * messages, which gives neither any right.
 */
class PageFrame {
  readonly #box: HTMLDivElement;
  readonly #frame: HTMLIFrameElement;
  readonly #options: PageFrameHostOptions;
  readonly #closed = new AbortController();
  readonly #ended = Promise.withResolvers<PageRefusal | null>();
  #timer: number | undefined;

  constructor(
    options: PageFrameHostOptions,
    guard: KeyboardGuard,
    title: string,
  ) {
    const { appFrame, hostWindow } = options;
    const slot = appFrame.parentElement;
    if (slot === null)
      throw new AppError("The App's window is closed", {
        code: "DISCONNECTED",
        retryable: false,
      });
    this.#options = options;
    const { document } = hostWindow;
    this.#box = document.createElement("div");
    this.#box.dataset.pageFrame = "";
    this.#box.style.cssText =
      "position:absolute;overflow:hidden;margin:0;visibility:hidden";
    this.#frame = document.createElement("iframe");
    this.#frame.title = title;
    this.#frame.setAttribute("sandbox", pageFrameSandbox);
    // Another Site can set cookies for the whole domain, enough to have every
    // request refused. Here the frame keeps only what it was given itself.
    this.#frame.setAttribute("credentialless", "");
    this.#frame.referrerPolicy = "no-referrer";
    // Browsers that don't know this policy ignore it; the guard acts there.
    this.#frame.allow = "focus-without-user-activation 'none'";
    this.#frame.style.cssText =
      "display:block;width:100%;height:100%;border:0;background:#fff";
    const cover = document.createElement("div");
    cover.style.cssText = "position:absolute;inset:0";
    const stop = () => {
      const element = document.createElement("span");
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", `Go into ${title}`);
      element.style.cssText = "position:absolute;width:1px;height:1px";
      return element;
    };
    const stops = [stop(), stop()] as const;
    this.#box.append(...stops);
    stops[0].after(cover);
    if (hostWindow.getComputedStyle(slot).position === "static")
      slot.style.position = "relative";
    slot.style.overflow = "hidden";
    this.#followApp(slot);
    guard.watch(
      {
        box: this.#box,
        frame: this.#frame,
        cover,
        stops,
        evict: () => {
          this.end("took_keyboard");
        },
        pointed: false,
        invited: false,
        robberies: [],
      },
      this.#closed.signal,
    );
    // Right after the App's frame, and after another page of it: whatever the
    // host adds later lies above.
    const next = appFrame.nextElementSibling;
    const before =
      next?.matches("[data-page-frame]") === true ? next : appFrame;
    before.after(this.#box);
  }

  get ended(): Promise<PageRefusal | null> {
    return this.#ended.promise;
  }

  place(insets: PageInsets): void {
    const { top, right, bottom, left } = insets;
    this.#box.style.inset = [top, right, bottom, left]
      .map((edge) => `${String(edge)}px`)
      .join(" ");
  }

  load(url: string): Promise<void> {
    const { hostWindow } = this.#options;
    const { signal } = this.#closed;
    return new Promise((resolve, reject) => {
      const late = hostWindow.setTimeout(() => {
        reject(
          new AppError(
            `The page did not load within ${String(loadMs / 1_000)} seconds`,
            { code: "TIMEOUT", retryable: true },
          ),
        );
      }, loadMs);
      this.#frame.addEventListener(
        "load",
        () => {
          hostWindow.clearTimeout(late);
          // Until now the App's own loading state shows through.
          this.#box.style.visibility = "visible";
          resolve();
        },
        { once: true, signal },
      );
      signal.addEventListener("abort", () => {
        hostWindow.clearTimeout(late);
        reject(replaced());
      });
      const address = isolatedAddress(url, hostWindow);
      // The frame keeps its name when a link in it opens another page. A
      // browser only takes the name along with the frame itself.
      this.#frame.name = new URL(address).search;
      this.#frame.src = address;
      this.#box.firstElementChild?.after(this.#frame);
    });
  }

  /** Ask for more time before the view closes; only a refusal ends it early. */
  keepOpen(
    renew: (signal: AbortSignal) => ReturnType<PageViewPort["renew"]>,
    expiresAt: number,
  ): void {
    const { hostWindow } = this.#options;
    const { signal } = this.#closed;
    const again = (delay: number) => {
      this.#timer = hostWindow.setTimeout(() => {
        void renew(signal).then(
          (renewed) => {
            if (signal.aborted) return;
            if (renewed.kind === "refused") this.end(renewed.reason);
            else this.keepOpen(renew, renewed.expiresAt);
          },
          (cause: unknown) => {
            if (signal.aborted) return;
            const left = expiresAt - Date.now();
            if (left > 0) {
              again(Math.min(retryMs, left));
              return;
            }
            reportCatchFailure("page-frame.renew", cause);
            this.end("closed");
          },
        );
      }, delay);
    };
    again(Math.max(0, expiresAt - Date.now() - renewAheadMs));
  }

  end(reason: PageRefusal | null): void {
    if (this.#closed.signal.aborted) return;
    this.#closed.abort();
    this.#options.hostWindow.clearTimeout(this.#timer);
    this.#box.remove();
    this.#ended.resolve(reason);
  }

  /** The page is there exactly as long, and as visibly, as its App. */
  #followApp(slot: HTMLElement): void {
    const { appFrame } = this.#options;
    const { signal } = this.#closed;
    const follow = () => {
      if (appFrame.parentElement !== slot) this.end(null);
      else if (this.#box.hidden !== appFrame.hidden)
        this.#box.hidden = appFrame.hidden;
    };
    const observer = new MutationObserver(follow);
    observer.observe(slot, { childList: true });
    observer.observe(appFrame, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
    signal.addEventListener("abort", () => {
      observer.disconnect();
    });
    follow();
    // Another document in the App's frame did not ask for this page.
    appFrame.addEventListener(
      "load",
      () => {
        this.end(null);
      },
      { signal },
    );
  }
}

class Pane {
  page: PageFrame | undefined;
  /**
   * The page asked for last, until a hide. Its App may change the room it
   * leaves before the page is there, so the latest room is kept with it.
   */
  request: { insets: PageInsets } | undefined;
}

/**
 * The host's side of {@link PageViewCapability}, one per App connection. It
 * holds two panes and no more, each under the same rules.
 */
export class PageFrameHost extends RpcTarget implements PageViewCapability {
  readonly #options: PageFrameHostOptions;
  readonly #guard: KeyboardGuard;
  readonly #panes = { first: new Pane(), second: new Pane() } satisfies Record<
    PagePane,
    Pane
  >;

  constructor(options: PageFrameHostOptions) {
    super();
    this.#options = options;
    this.#guard = new KeyboardGuard(options);
    options.signal.addEventListener("abort", () => {
      this[Symbol.dispose]();
    });
  }

  async show(value: PageShow): Promise<ShownPage> {
    const {
      insets,
      pageId,
      pane: name,
      version,
    } = decode(pageShowSchema, value);
    const { port, signal } = this.#options;
    signal.throwIfAborted();
    const pane = this.#panes[name];
    const request = { insets };
    pane.request = request;
    const view = await port.open({ pageId, version }, signal);
    // A later request, a hide or a closed window answers first.
    const late = request !== pane.request || signal.aborted;
    if (view.kind === "refused") {
      if (!late) pane.page?.end(null);
      return view;
    }
    const close = () => {
      port.close({ pageId, viewId: view.viewId }).catch((cause: unknown) => {
        // The view closes by itself a few minutes later.
        reportCatchFailure("page-frame.close", cause);
      });
    };
    if (late) {
      close();
      throw replaced();
    }
    pane.page?.end(null);
    const page = new PageFrame(this.#options, this.#guard, view.title);
    pane.page = page;
    void page.ended.then(close);
    page.place(request.insets);
    try {
      await page.load(view.url);
    } catch (cause) {
      page.end(null);
      throw cause;
    }
    page.keepOpen(
      (renewal) => port.renew({ pageId, viewId: view.viewId }, renewal),
      view.expiresAt,
    );
    return { kind: "shown", title: view.title, version: view.version };
  }

  place(value: PagePlace): Promise<void> {
    const { insets, pane } = decode(pagePlaceSchema, value);
    const { page, request } = this.#panes[pane];
    if (request !== undefined) request.insets = insets;
    // The page before the one that is on its way is still there.
    page?.place(insets);
    return Promise.resolve();
  }

  hide(value: PagePane): Promise<void> {
    this.#clear(this.#panes[decode(pagePaneSchema, value)]);
    return Promise.resolve();
  }

  ended(value: PagePane): Promise<PageRefusal | null> {
    const { page } = this.#panes[decode(pagePaneSchema, value)];
    return page?.ended ?? Promise.resolve(null);
  }

  [Symbol.dispose](): void {
    this.#clear(this.#panes.first);
    this.#clear(this.#panes.second);
  }

  #clear(pane: Pane): void {
    pane.request = undefined;
    pane.page?.end(null);
    pane.page = undefined;
  }
}
