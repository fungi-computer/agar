import { afterEach, expect, it, vi } from "vitest";
import { AppCallsHost, AppMethodsHost } from "./app-host.js";
import { appCallInputMaxBytes } from "./apps.js";
import { appBodySizeMessage, describeAppError } from "./errors.js";
import { thrownByHost } from "./internal/app-error-restore.js";
import { restoreAppError } from "./internal/failure-rpc.js";
import { AppFailureCodec } from "./internal/failure-codec.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const refused = async (body: string) => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      AppFailureCodec.toResponse({
        reason: "request_too_large",
        retryable: false,
      }),
    ),
  );
  const host = new AppMethodsHost({
    resolve: () => ({ url: "/apps/a/methods/save" }),
  });
  return host.call("save", body).catch((cause: unknown) => cause);
};

const message =
  "This request is 303 KB. The most that can be sent in one go is 188 KB.";

it("names the size sent and the limit the host states", async () => {
  const failure = await refused(JSON.stringify("x".repeat(310_000)));
  expect(describeAppError(failure)).toMatchObject({
    message,
    retryable: false,
  });
});

it("keeps the sizes across a connection that drops the error's class", async () => {
  const failure = await refused(JSON.stringify("x".repeat(310_000)));
  if (!(failure instanceof Error)) throw new Error("Expected a refusal");
  const crossed = Object.assign(
    new Error(failure.message),
    Object.fromEntries(Object.entries(failure)),
  );
  crossed.name = "Error";
  for (const restored of [restoreAppError(crossed), thrownByHost(crossed)])
    expect(restored?.size).toEqual({
      bytes: 310_002,
      limit: appCallInputMaxBytes,
    });
});

it("refuses an oversize cross-App call with both sizes", async () => {
  const host = new AppCallsHost({ resolve: () => "/unused" });
  await expect(
    host.call("app_bonsai", "save", JSON.stringify("x".repeat(310_000))),
  ).rejects.toThrow(message);
});

it("never shows one byte over as the limit itself", () => {
  expect(
    appBodySizeMessage("This file", {
      bytes: appCallInputMaxBytes + 1,
      limit: appCallInputMaxBytes,
    }),
  ).toContain("189 KB");
});
