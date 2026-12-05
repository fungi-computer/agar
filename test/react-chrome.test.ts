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
