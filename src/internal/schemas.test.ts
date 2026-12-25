import { parseStatusItems } from "./status.js";
import { describe, expect, it } from "vitest";
import { rpcFailure, unwrapRpcResult } from "./result.js";
import { AppError } from "../errors.js";
import {
  parseBrowserAction,
  parseFileSave,
  parseVoidResult,
  parseContext,
  parseNavigationActivation,
  parseNavigationState,
  parseNavigationRelay,
  parseNavigationStateInput,
  parseReady,
  parseConnect,
  parseConnectRequest,
} from "./schemas.js";

const readyTags = {
  2: "fungi.app.ready",
  3: "fungi.app.ready.v3",
  4: "fungi.app.ready.v4",
  5: "fungi.app.ready.v5",
} as const;

it("negotiates only published 2, 3 and 4 and current 5, with version-specific ready tags", () => {
  for (const protocolVersion of [2, 3, 4, 5] as const) {
    expect(
      parseReady({
        type: readyTags[protocolVersion],
        protocolVersion,
      }).protocolVersion,
    ).toBe(protocolVersion);
    expect(
      parseConnectRequest({ epoch: "epoch", protocolVersion }).protocolVersion,
    ).toBe(protocolVersion);
    expect(
      parseConnect({
        type: "fungi.app.connect",
        epoch: "epoch",
        protocolVersion,
      }).protocolVersion,
    ).toBe(protocolVersion);
  }
  for (const protocolVersion of [1, 6, 2.5, "3", null]) {
    expect(() =>
      parseReady({ type: "fungi.app.ready", protocolVersion }),
    ).toThrow(AppError);
    expect(() =>
      parseConnectRequest({ epoch: "epoch", protocolVersion }),
    ).toThrow(AppError);
    expect(() =>
      parseConnect({
        type: "fungi.app.connect",
        epoch: "epoch",
        protocolVersion,
      }),
    ).toThrow(AppError);
  }
  expect(() =>
    parseReady({ type: "fungi.app.ready", protocolVersion: 3 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({ type: "fungi.app.ready.v3", protocolVersion: 2 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({ type: "fungi.app.ready.v3", protocolVersion: 4 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({ type: "fungi.app.ready.v4", protocolVersion: 3 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({ type: "fungi.app.ready.v4", protocolVersion: 5 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({ type: "fungi.app.ready.v5", protocolVersion: 4 }),
  ).toThrow(AppError);
  expect(() =>
    parseReady({
      type: "fungi.app.ready.v3",
      protocolVersion: 3,
      inventedSupport: true,
    }),
  ).toThrow(AppError);
});

const context = {
  computerId: null,
  teamHasComputers: false,
  computerAccessGranted: false,
  focus: { editing: false, surface: null },
  visibility: "visible",
} as const;

it("preserves the non-retryable safety-filter verdict through the RPC failure codec", () => {
  const failure = new AppError(
    "The model refused this generation. Change the prompt or reference image and send again.",
    {
      code: "SAFETY_FILTER_REFUSED",
      retryable: false,
    },
  );
  const parsed = parseVoidResult(rpcFailure(failure));
  expect(() => {
    unwrapRpcResult(parsed);
  }).toThrow(
    expect.objectContaining({
      code: "SAFETY_FILTER_REFUSED",
      retryable: false,
    }),
  );
});

describe("AppContext open request", () => {
  it("preserves the optional host-selected Computer name without inventing one from its ID", () => {
    const selected = {
      ...context,
      computerId: "computer-one",
      openRequest: null,
    };
    expect(
      parseContext({ ...selected, computerName: "Workshop" }),
    ).toMatchObject({
      computerId: "computer-one",
      computerName: "Workshop",
    });
    expect(parseContext({ ...selected, computerName: null })).toHaveProperty(
      "computerName",
      null,
    );
    expect(parseContext(selected)).not.toHaveProperty("computerName");
    expect(() => parseContext({ ...selected, computerName: 42 })).toThrow(
      AppError,
    );
  });

  it("preserves host-owned Team Computer facts", () => {
    const parsed = parseContext({
      ...context,
      openRequest: null,
    });

    expect(parsed.teamHasComputers).toBe(false);
    expect(parsed.computerAccessGranted).toBe(false);
  });

  it("preserves an unknown Team Computer fact from the host", () => {
    const parsed = parseContext({
      ...context,
      teamHasComputers: null,
      openRequest: null,
    });

    expect(parsed.teamHasComputers).toBeNull();
  });

  it("decodes host setup facts and treats their absence as old-host", () => {
    const setup = {
      models: "missing",
      media: "unknown",
      git: "ready",
      terminal: "exec-only",
    } as const;
    expect(
      parseContext({ ...context, openRequest: null, setup }).setup,
    ).toEqual(setup);
    expect(parseContext({ ...context, openRequest: null })).not.toHaveProperty(
      "setup",
    );
  });

  it("decodes the App's own right states and refuses names the catalog lacks", () => {
    const permissions = {
      "git.repository": "missing",
      "app.events.emit": "granted",
    } as const;
    expect(
      parseContext({ ...context, openRequest: null, permissions }).permissions,
    ).toEqual(permissions);
    expect(parseContext({ ...context, openRequest: null })).not.toHaveProperty(
      "permissions",
    );
    for (const bad of [
      { "git.push": "granted" },
      { "git.repository": "yes" },
      { "git.repository": null },
    ])
      expect(() =>
        parseContext({ ...context, openRequest: null, permissions: bad }),
      ).toThrow(AppError);
  });

  it("preserves a host runtime refusal in App context", () => {
    const setup = {
      models: "missing",
      media: "missing",
      git: "unknown",
      terminal: "missing",
      terminalReason: "Workspace sandbox unavailable",
      completion: "pending",
    };
    expect(
      parseContext({ ...context, openRequest: null, setup }).setup,
    ).toEqual(setup);
  });

  it("refuses setup values the contract does not name", () => {
    const setup = {
      models: "ready",
      media: "ready",
      git: "ready",
      terminal: "ready",
    };
    for (const bad of [
      { ...setup, models: "yes" },
      { ...setup, completion: "ready" },
      { ...setup, terminal: "pty" },
      { ...setup, git: null },
      { ...setup, extra: "ready" },
      { models: "ready" },
    ])
      expect(() =>
        parseContext({ ...context, openRequest: null, setup: bad }),
      ).toThrow(AppError);
  });

  it("rejects the removed Agent Session launch kind", () => {
    expect(() =>
      parseContext({
        ...context,
        openRequest: {
          kind: "open-agent-session",
          requestId: "grove-open-request-1",
          agentId: "agent-a",
          sessionId: "session-a",
        },
      }),
    ).toThrow(AppError);
  });

  it("copies a bounded navigation request at the host boundary", () => {
    const openRequest = {
      kind: "navigate",
      requestId: "app-open-1",
      params: [{ key: "level", value: "garden" }],
    };
    const parsed = parseContext({ ...context, openRequest });
    expect(parsed.openRequest).toEqual(openRequest);
    expect(Object.isFrozen(parsed.openRequest)).toBe(true);
  });

  it("preserves a full Computer path in an App navigation request", () => {
    const path = `/${"界".repeat(4095)}`;
    const openRequest = {
      kind: "navigate",
      requestId: "recent-file-open",
      params: [{ key: "path", value: path }],
    };
    const parsed = parseContext({ ...context, openRequest });
    expect(parsed.openRequest).toEqual(openRequest);
    expect(() =>
      parseContext({
        ...context,
        openRequest: {
          ...openRequest,
          params: [{ key: "path", value: `${path}x` }],
        },
      }),
    ).toThrow(AppError);
  });

  it("accepts a bounded compose intent without turning it into a prompt", () => {
    const parsed = parseContext({
      ...context,
      openRequest: {
        kind: "compose",
        requestId: "compose-1",
        text: "Make me a game about…",
      },
    });
    expect(parsed.openRequest).toEqual({
      kind: "compose",
      requestId: "compose-1",
      text: "Make me a game about…",
    });
    expect(Object.isFrozen(parsed.openRequest)).toBe(true);
    // An empty compose is Quick chat asking an open App for a composer.
    expect(
      parseContext({
        ...context,
        openRequest: { kind: "compose", requestId: "compose-2", text: "" },
      }).openRequest,
    ).toEqual({ kind: "compose", requestId: "compose-2", text: "" });
    expect(() =>
      parseContext({
        ...context,
        openRequest: {
          kind: "compose",
          requestId: "compose-3",
          text: "x".repeat(2_001),
        },
      }),
    ).toThrow(AppError);
  });

  it("rejects malformed or unknown launch requests", () => {
    for (const openRequest of [
      {
        kind: "open-agent-session",
        requestId: "",
        agentId: "agent-a",
        sessionId: "session-a",
      },
      {
        kind: "open-agent-session",
        requestId: "request-1",
        agentId: "agent-a",
        sessionId: "",
      },
      {
        kind: "open-agent-session",
        requestId: "request-1",
        agentId: "agent-a",
        sessionId: "session-a",
        extra: true,
      },
      {
        kind: "open-unknown",
        requestId: "request-1",
        agentId: "agent-a",
        sessionId: "session-a",
      },
      {
        kind: "play-game",
        requestId: "game-open-1",
        slug: "mossy-run",
        portalOrigin: "http://vishnu.shiit.app",
      },
    ]) {
      expect(() => parseContext({ ...context, openRequest })).toThrow(AppError);
    }
  });

  it("requires the current context contract's explicit null request", () => {
    expect(() => parseContext(context)).toThrow(AppError);
  });
});

describe("App navigation contract", () => {
  it("projects a version 3 report without its contract version", () => {
    expect(
      parseNavigationState({
        contractVersion: 3,
        canGoBack: true,
        canGoForward: false,
        title: "Leaderboard",
      }),
    ).toEqual({ canGoBack: true, canGoForward: false, title: "Leaderboard" });
    expect(
      parseNavigationState({
        contractVersion: 3,
        canGoBack: false,
        canGoForward: false,
      }),
    ).toEqual({ canGoBack: false, canGoForward: false });
  });

  it.each([
    { contractVersion: 2, canGoBack: true, canGoForward: false },
    { canGoBack: true, canGoForward: false },
    { contractVersion: 3, canGoBack: true },
    { contractVersion: 3, canGoBack: true, canGoForward: "yes" },
    { contractVersion: 3, canGoBack: "yes" },
    { contractVersion: 3, canGoBack: true, canGoForward: false, title: "" },
    {
      contractVersion: 3,
      canGoBack: true,
      canGoForward: false,
      title: " padded ",
    },
    {
      contractVersion: 3,
      canGoBack: true,
      canGoForward: false,
      title: "x".repeat(81),
    },
    {
      contractVersion: 3,
      canGoBack: true,
      canGoForward: false,
      href: "/secret",
    },
    null,
  ])("rejects a malformed host-edge report %#", (value) => {
    expect(() => parseNavigationState(value)).toThrow(AppError);
  });

  it("trims the App's title and drops an empty one before it travels", () => {
    expect(
      parseNavigationStateInput({
        canGoBack: true,
        canGoForward: false,
        title: "  Detail  ",
      }),
    ).toEqual({
      contractVersion: 3,
      canGoBack: true,
      canGoForward: false,
      title: "Detail",
    });
    expect(
      parseNavigationStateInput({
        canGoBack: false,
        canGoForward: false,
        title: " ",
      }),
    ).toEqual({ contractVersion: 3, canGoBack: false, canGoForward: false });
    expect(() =>
      parseNavigationStateInput({
        canGoBack: true,
        canGoForward: false,
        title: "x".repeat(81),
      }),
    ).toThrow(AppError);
  });
});

it("preserves bounded icon commands and bead statuses across the navigation wire", () => {
  const state = {
    canGoBack: true,
    canGoForward: false,
    primary: [
      {
        id: "run",
        label: "Run",
        icon: "play",
        disabled: true,
        statusTone: "warning",
      },
      {
        id: "collections",
        label: "Collections",
        icon: "folder",
        expanded: true,
      },
    ],
    status: [{ id: "saved", label: "Saved", presentation: "bead" }],
  };
  const wire = parseNavigationStateInput(state);
  expect(parseNavigationState(wire)).toEqual(state);
  expect(() =>
    parseNavigationStateInput({
      ...state,
      primary: [{ ...state.primary[0], statusTone: "invented" }],
    }),
  ).toThrow(AppError);
  expect(() =>
    parseNavigationStateInput({
      ...state,
      primary: [{ ...state.primary[0], icon: "unregistered" }],
    }),
  ).toThrow(AppError);
  expect(() =>
    parseNavigationStateInput({
      ...state,
      status: [{ ...state.status[0], presentation: "invisible" }],
    }),
  ).toThrow(AppError);
});

it("preserves typed credit refusal in ordinary host RPC replies", () => {
  const failure = rpcFailure(
    new AppError("Credit is required", {
      code: "INSUFFICIENT_CREDIT",
      retryable: false,
    }),
  );
  const parsed = parseVoidResult(failure);
  expect(parsed).toMatchObject({
    ok: false,
    error: { reason: "insufficient_credit", retryable: false },
  });
  expect(() => {
    unwrapRpcResult(parsed);
  }).toThrow(
    expect.objectContaining({ code: "INSUFFICIENT_CREDIT", retryable: false }),
  );
});

it("bounds browser actions by actual bytes and rejects filenames with a path", () => {
  expect(
    parseBrowserAction({
      kind: "saveFile",
      name: "../pond.json",
      mime: "application/json",
      bytes: new Uint8Array(),
    }),
  ).toEqual({ kind: "refused", reason: "invalid-request" });
  expect(
    parseBrowserAction({
      kind: "saveFile",
      name: "pond.bin",
      mime: "application/octet-stream",
      bytes: new Uint8Array(32 * 1024 * 1024 + 1),
    }),
  ).toEqual({ kind: "refused", reason: "too-large" });
  expect(
    parseBrowserAction({ kind: "copyText", text: "🌿".repeat(262145) }),
  ).toEqual({ kind: "refused", reason: "too-large" });
  expect(
    parseBrowserAction({ kind: "copyText", text: "Pond", surprise: true }),
  ).toEqual({ kind: "refused", reason: "invalid-request" });
  // An App's frame copies by itself; the host takes no text from it.
  expect(parseFileSave({ kind: "copyText", text: "Pond" })).toEqual({
    kind: "refused",
    reason: "invalid-request",
  });
  const bytes = new Uint8Array([0, 255]);
  const parsed = parseBrowserAction({
    kind: "saveFile",
    name: "pond.bin",
    mime: "application/octet-stream",
    bytes,
  });
  bytes[0] = 99;
  expect(parsed).toEqual({
    kind: "saveFile",
    name: "pond.bin",
    mime: "application/octet-stream",
    bytes: new Uint8Array([0, 255]),
  });
});

describe("status item priority", () => {
  it("keeps the low priority and refuses any other", () => {
    const items = parseStatusItems([
      { id: "saved", kind: "text", text: "Saved", priority: "low" },
      { id: "plain", kind: "text", text: "Plain" },
    ]);
    expect(items[0]).toMatchObject({ priority: "low" });
    expect(items[1]).not.toHaveProperty("priority");
    for (const priority of ["high", "", null])
      expect(() =>
        parseStatusItems([
          {
            id: "saved",
            kind: "toggle",
            text: "Saved",
            pressed: true,
            priority,
          },
        ]),
      ).toThrow(AppError);
  });
});

it("round-trips frozen v3 views and refuses ambiguous or unbounded view reports", () => {
  const state = {
    canGoBack: false,
    canGoForward: false,
    views: [
      { id: "inbox", label: "Inbox", icon: "chat", count: 2, hint: "G I" },
      { id: "approvals", label: "Approvals" },
    ],
    view: "inbox",
  };
  const wire = parseNavigationStateInput(state);
  expect(wire.contractVersion).toBe(3);
  const parsed = parseNavigationState(wire);
  expect(parsed).toEqual(state);
  const relayed = parseNavigationRelay(parsed);
  expect(relayed).toEqual(state);
  expect(Object.isFrozen(relayed)).toBe(true);
  expect(Object.isFrozen(relayed?.views?.[0])).toBe(true);
  expect(parseNavigationRelay(null)).toBeNull();
  expect(() => parseNavigationRelay(wire)).toThrow(AppError);
  expect(Object.isFrozen(parsed.views)).toBe(true);
  expect(Object.isFrozen(parsed.views?.[0])).toBe(true);
  for (const change of [
    { view: undefined },
    { view: "absent" },
    { views: undefined },
    { views: [] },
    {
      views: Array.from({ length: 7 }, (_, id) => ({
        id: String(id),
        label: "View",
      })),
    },
    { views: [state.views[0], state.views[0]] },
    { views: [{ id: "inbox", label: "Inbox", icon: "unknown" }] },
    { views: [{ id: "inbox", label: "Inbox", count: -1 }] },
    { views: [{ id: "inbox", label: "Inbox", count: 1.5 }] },
    {
      crumbs: [
        {
          id: "view",
          label: "View",
          siblings: [{ id: "inbox", label: "Inbox" }],
        },
      ],
    },
  ]) {
    expect(() => parseNavigationStateInput({ ...state, ...change })).toThrow(
      AppError,
    );
    expect(() => parseNavigationRelay({ ...state, ...change })).toThrow(
      AppError,
    );
  }
  expect(() => parseNavigationState({ ...wire, contractVersion: 2 })).toThrow(
    AppError,
  );
  expect(
    parseNavigationActivation({ kind: "view", viewId: "approvals" }),
  ).toEqual({ kind: "view", viewId: "approvals" });
});
