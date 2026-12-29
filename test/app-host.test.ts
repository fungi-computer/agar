import { afterEach, expect, it, vi } from "vitest";
import { AppBackendHost, AppMethodsHost } from "../src/app-host.js";
import { AppFailureCodec } from "../src/failure.js";
import { describeAppError } from "../src/errors.js";

afterEach(() => vi.unstubAllGlobals());

for (const kind of ["backend", "method"] as const) {
  it(`${kind} resolves a fresh selection and retries once`, async () => {
    let version = 1;
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        version === 1
          ? AppFailureCodec.toResponse({
              reason: "selection_changed",
              retryable: false,
            })
          : Response.json({ items: [] }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const refresh = vi.fn(() => {
      version = 2;
      return Promise.resolve(true);
    });
    const resolve = vi.fn(
      () => `https://host.test/invoke?authorityVersion=${String(version)}`,
    );
    const host =
      kind === "backend"
        ? new AppBackendHost({ resolve, onSelectionChanged: refresh })
        : new AppMethodsHost({
            resolve: () => ({ url: resolve() }),
            onSelectionChanged: refresh,
          });
    const result =
      host instanceof AppBackendHost
        ? await host.request("{}")
        : await host.call("listWorkflows", "{}");
    expect(result).toEqual({ items: [] });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0]).toBe(
      "https://host.test/invoke?authorityVersion=2",
    );
  });

  it(`${kind} stops after the second selection conflict`, async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        AppFailureCodec.toResponse({
          reason: "selection_changed",
          retryable: false,
        }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const refresh = vi.fn(() => Promise.resolve(true));
    const host =
      kind === "backend"
        ? new AppBackendHost({
            resolve: () => "https://host.test/invoke",
            onSelectionChanged: refresh,
          })
        : new AppMethodsHost({
            resolve: () => ({ url: "https://host.test/methods/listWorkflows" }),
            onSelectionChanged: refresh,
          });
    await expect(
      host instanceof AppBackendHost
        ? host.request("{}")
        : host.call("listWorkflows", "{}"),
    ).rejects.toMatchObject({ code: "SELECTION_CHANGED" });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
}

it("does not refresh or replay an ordinary method conflict", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      AppFailureCodec.toResponse({ reason: "conflict", retryable: false }),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const refresh = vi.fn(() => Promise.resolve(true));
  const host = new AppMethodsHost({
    resolve: () => ({ url: "https://host.test/methods/save" }),
    onSelectionChanged: refresh,
  });
  await expect(host.call("save", "{}")).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(refresh).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
});

it("does not replay a call when the selection refresh fails", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      AppFailureCodec.toResponse({
        reason: "selection_changed",
        retryable: false,
      }),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const host = new AppMethodsHost({
    resolve: () => ({ url: "https://host.test/methods/save" }),
    onSelectionChanged: () => Promise.resolve(false),
  });
  await expect(host.call("save", "{}")).rejects.toMatchObject({
    code: "SELECTION_CHANGED",
  });
  expect(fetch).toHaveBeenCalledOnce();
});

it("does not replay after the window closes during selection refresh", async () => {
  const controller = new AbortController();
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      AppFailureCodec.toResponse({
        reason: "selection_changed",
        retryable: false,
      }),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const host = new AppMethodsHost({
    signal: controller.signal,
    resolve: () => ({ url: "https://host.test/methods/save" }),
    onSelectionChanged: () => {
      controller.abort();
      return Promise.resolve(true);
    },
  });
  await expect(host.call("save", "{}")).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(fetch).toHaveBeenCalledOnce();
});

it("App calls validate the declared target grammar and bounded JSON before resolving their host", async () => {
  const { AppCallsHost } = await import("../src/app-host.js");
  const { appCallInputMaxBytes } = await import("../src/apps.js");
  const resolve = vi.fn(
    () => "https://host.test/apps/inkcap/calls/app_bonsai/files.read",
  );
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(Response.json({ text: "Readme" })),
  );
  vi.stubGlobal("fetch", fetch);
  const host = new AppCallsHost({ resolve });
  const invalid: readonly (readonly [string, string, string])[] = [
    ["../another-app", "files.read", "{}"],
    ["app_bonsai", "../methods", "{}"],
    ["app_bonsai", "files.read", "not JSON"],
    [
      "app_bonsai",
      "files.read",
      JSON.stringify("x".repeat(appCallInputMaxBytes)),
    ],
  ];
  for (const [appId, method, input] of invalid)
    await expect(host.call(appId, method, input)).rejects.toBeInstanceOf(Error);
  expect(resolve).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  await expect(host.call("app_bonsai", "files.read", "{}")).resolves.toEqual({
    text: "Readme",
  });
  expect(resolve).toHaveBeenCalledWith(
    "app_bonsai",
    "files.read",
    expect.any(AbortSignal),
  );
});

it("an aborted App-call handle never resolves or sends another request", async () => {
  const { AppCallsHost } = await import("../src/app-host.js");
  const mount = new AbortController();
  const resolve = vi.fn(
    () => "https://host.test/apps/inkcap/calls/app_bonsai/files.read",
  );
  const host = new AppCallsHost({ resolve, signal: mount.signal });
  mount.abort();
  await expect(
    host.call("app_bonsai", "files.read", "{}"),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(resolve).not.toHaveBeenCalled();
});

it.each([
  [400, "invalid"],
  [403, "forbidden"],
  [404, "not_found"],
  [409, "conflict"],
  [503, "unavailable"],
] as const)(
  "gives the App the sentence a method refused with (%s)",
  async (status, code) => {
    const message = "This project has no package.json in its main folder.";
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(() =>
        Promise.resolve(Response.json({ error: code, message }, { status })),
      ),
    );
    const host = new AppMethodsHost({
      resolve: () => ({ url: "https://host.test/methods/apps.register" }),
    });
    const refused = await host
      .call("apps.register", "{}")
      .catch((cause: unknown) => cause);
    expect(refused).toMatchObject({
      code: "METHOD_REFUSED",
      retryable: code === "unavailable",
    });
    expect(describeAppError(refused).message).toBe(message);
  },
);
