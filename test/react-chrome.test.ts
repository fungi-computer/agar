// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ChromeProvider, useChrome } from "../src/react.js";
import type {
  HostNavigation,
  AppNavigationActivationHandler,
  AppNavigationState,
} from "../src/window.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const container = document.createElement("div");
const root = createRoot(container);
afterEach(async () => {
  await act(async () => {
    root.render(null);
    await Promise.resolve();
  });
});
it("places the root first, routes crumb activation, and removes an unmounted part", async () => {
  let published: AppNavigationState = { canGoBack: false, canGoForward: false };
  let activate: AppNavigationActivationHandler | undefined;
  const select = vi.fn();
  const navigation: HostNavigation = {
    publish: (state) => {
      published = state;
      return Promise.resolve();
    },
    onBack: () => () => undefined,
    onForward: () => () => undefined,
    onActivate: (handler) => {
      activate = handler;
      return () => {
        activate = undefined;
      };
    },
  };
  function Part({ name, children }: { name: string; children?: ReactNode }) {
    useChrome(name, { crumbs: [{ id: name, label: name, select }] });
    return children;
  }
  const tree = (child: boolean) =>
    createElement(ChromeProvider, {
      root: "root",
      navigation,
      children: createElement(
        Part,
        { name: "root" },
        child ? createElement(Part, { name: "page" }) : null,
      ),
    });
  await act(async () => {
    root.render(tree(true));
    await Promise.resolve();
  });
  expect(published.crumbs?.map((crumb) => crumb.id)).toEqual(["root", "page"]);
  await activate?.({ kind: "crumb", crumbId: "page", siblingId: "other" });
  expect(select).toHaveBeenCalledWith("other");
  await act(async () => {
    root.render(tree(false));
    await Promise.resolve();
  });
  expect(published.crumbs?.map((crumb) => crumb.id)).toEqual(["root"]);
});

it("publishes one owner's views, routes selection, and withdraws views on unmount", async () => {
  let published: AppNavigationState = { canGoBack: false, canGoForward: false };
  let activate: AppNavigationActivationHandler | undefined;
  const select = vi.fn();
  const navigation: HostNavigation = {
    publish: (state) => {
      published = state;
      return Promise.resolve();
    },
    onBack: () => () => undefined,
    onForward: () => () => undefined,
    onActivate: (handler) => {
      activate = handler;
      return () => {
        activate = undefined;
      };
    },
  };
  function Views() {
    useChrome("views", {
      views: {
        items: [
          { id: "inbox", label: "Inbox" },
          { id: "approvals", label: "Approvals" },
        ],
        value: "inbox",
        select,
      },
    });
    return null;
  }
  await act(() => {
    root.render(
      createElement(ChromeProvider, {
        navigation,
        root: "root",
        children: createElement(Views),
      }),
    );
    return Promise.resolve();
  });
  expect(published.view).toBe("inbox");
  expect(published.views).toHaveLength(2);
  expect(await activate?.({ kind: "view", viewId: "approvals" })).toBe(true);
  expect(select).toHaveBeenCalledWith("approvals");
  await act(() => {
    root.render(
      createElement(ChromeProvider, {
        navigation,
        root: "root",
        children: null,
      }),
    );
    return Promise.resolve();
  });
  expect(published.views).toBeUndefined();
  expect(published.view).toBeUndefined();
});

it("after a refused report, still says the most urgent state", async () => {
  const sent: AppNavigationState[] = [];
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const navigation: HostNavigation = {
    publish: (state) => {
      sent.push(state);
      return state.status !== undefined && state.status.length > 1
        ? Promise.reject(new Error("refused"))
        : Promise.resolve();
    },
    onBack: () => () => undefined,
    onForward: () => () => undefined,
    onActivate: () => () => undefined,
  };
  function Part() {
    useChrome("root", {
      status: [
        { id: "version", label: "Draft" },
        { id: "saved", label: "Not saved", tone: "error" },
      ],
    });
    return null;
  }
  await act(async () => {
    root.render(
      createElement(ChromeProvider, {
        root: "root",
        navigation,
        children: createElement(Part),
      }),
    );
    await Promise.resolve();
  });
  expect(sent.at(-1)?.status).toEqual([
    { id: "saved", label: "Not saved", tone: "error" },
  ]);
  expect(warn).toHaveBeenCalledWith(
    "app_navigation_refused",
    expect.any(Error),
  );
  warn.mockRestore();
});
