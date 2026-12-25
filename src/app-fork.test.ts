import { expect, it, vi } from "vitest";
import * as Schema from "effect/Schema";
import {
  createAppForkAction,
  readAppForkResult,
  appsFork,
  AppForkError,
  AppForkActionError,
  readAppForkResponse,
  appForkHttpError,
} from "./app-fork.js";
import { appOpenInputSchema, type AppOpenInput } from "./apps.js";
import { AppError } from "./errors.js";

const receipt = { appId: "app_myfork", repository: "team/source-copy" };
function fixture() {
  const fork = vi.fn(() => Promise.resolve(receipt));
  const open = vi
    .fn<(input: AppOpenInput) => Promise<void>>()
    .mockResolvedValue(undefined);
  const requestId = vi
    .fn()
    .mockReturnValueOnce("first-request")
    .mockReturnValue("second-request");
  return {
    fork,
    open,
    requestId,
    run: createAppForkAction({
      appId: "app_thirdparty",
      name: "Notes",
      fork,
      open,
      requestId,
    }),
  };
}

it("forks installed source and opens the returned fork in Grove as an unsent draft", async () => {
  const f = fixture();
  await expect(f.run()).resolves.toEqual(receipt);
  expect(f.fork).toHaveBeenCalledExactlyOnceWith({
    platformAppId: "app_thirdparty",
    requestId: "first-request",
  });
  const input = Schema.decodeUnknownSync(appOpenInputSchema)(
    f.open.mock.calls[0]?.[0],
  );
  expect(input).toMatchObject({ role: "inbox", intent: { kind: "compose" } });
  if (input.intent.kind !== "compose") throw new Error("Missing Grove draft");
  expect(input.intent.text).toContain("app_myfork");
  expect(input.intent.text).toContain("team/source-copy");
});

it("retries an uncertain reply with the same request identity and no premature Grove open", async () => {
  const f = fixture();
  f.fork.mockRejectedValueOnce(
    new AppError("The source reply was lost", {
      code: "HOST_FAILURE",
      retryable: true,
    }),
  );
  await expect(f.run()).rejects.toThrow("reply was lost");
  expect(f.open).not.toHaveBeenCalled();
  await f.run();
  expect(f.fork.mock.calls[0]).toEqual(f.fork.mock.calls[1]);
  expect(f.requestId).toHaveBeenCalledOnce();
});

it("a failed Grove handoff retries the already-created fork instead of copying again", async () => {
  const f = fixture();
  f.open.mockRejectedValueOnce(new Error("Grove is unavailable"));
  await expect(f.run()).rejects.toThrow("Grove is unavailable");
  await f.run();
  expect(f.fork).toHaveBeenCalledOnce();
  expect(f.open.mock.calls[0]).toEqual(f.open.mock.calls[1]);
  await f.run();
  expect(f.fork).toHaveBeenLastCalledWith({
    platformAppId: "app_thirdparty",
    requestId: "second-request",
  });
});

it("coalesces repeated clicks through the same owner request and handoff", async () => {
  const f = fixture();
  const first = f.run();
  const second = f.run();
  expect(second).toBe(first);
  await Promise.all([first, second]);
  expect(f.fork).toHaveBeenCalledOnce();
  expect(f.open).toHaveBeenCalledOnce();
});

it("keeps private-source refusals plain and starts a fresh request after a terminal refusal", async () => {
  const f = fixture();
  f.fork.mockImplementationOnce(() =>
    Promise.resolve().then(() =>
      readAppForkResult({
        kind: "refused",
        code: "source_private",
        message: "The publisher does not share this App's source for forking.",
      }),
    ),
  );
  await expect(f.run()).rejects.toThrow("does not share");
  expect(f.open).not.toHaveBeenCalled();
  await f.run();
  expect(f.requestId).toHaveBeenCalledTimes(2);
});

it("restores the source owner's closed refusal after RPC serialization", async () => {
  const received = Object.assign(
    new Error(
      "The publisher keeps this App's source private, so it cannot be forked.",
    ),
    { code: "source_private", retryable: false },
  );
  const handle = appsFork.schema.parse({
    fork: () => Promise.reject(received),
    forkable: () => Promise.resolve([]),
  });
  await expect(
    handle.fork({ platformAppId: "app_notes", requestId: "request-one" }),
  ).rejects.toBeInstanceOf(AppForkError);
  await expect(
    handle.fork({ platformAppId: "app_notes", requestId: "request-one" }),
  ).rejects.toMatchObject({ code: "source_private", retryable: false });
});

it("describes an invalid source response without showing its unexpected fields", () => {
  expect(() =>
    readAppForkResult({ unexpected: "private upstream diagnostics" }),
  ).toThrow("The fork response was invalid. Retry the same request.");
});

it("a terminal refusal from another SDK bundle starts a new request after its source changes", async () => {
  const f = fixture();
  f.fork.mockRejectedValueOnce(
    Object.assign(new Error("The source changed; start a new fork request."), {
      code: "source_changed",
      retryable: false,
    }),
  );
  await expect(f.run()).rejects.toMatchObject({
    code: "source_changed",
    retryable: false,
  });
  await f.run();
  expect(f.fork).toHaveBeenLastCalledWith({
    platformAppId: "app_thirdparty",
    requestId: "second-request",
  });
});

it("the largest supported source metadata still fits Grove's bounded draft", async () => {
  const fork = vi.fn(() =>
    Promise.resolve({ appId: "a".repeat(128), repository: "r".repeat(1024) }),
  );
  const open = vi.fn((input: AppOpenInput) => {
    Schema.decodeUnknownSync(appOpenInputSchema)(input);
    return Promise.resolve();
  });
  const run = createAppForkAction({
    appId: "s".repeat(128),
    name: "n".repeat(256),
    requestId: () => "request-one",
    fork,
    open,
  });
  await run();
  expect(open).toHaveBeenCalledOnce();
});

it("an unavailable request-id entropy source rejects normally before any fork and can be retried", async () => {
  const f = fixture();
  f.requestId
    .mockReset()
    .mockImplementationOnce(() => {
      throw new Error("Secure entropy is unavailable");
    })
    .mockReturnValue("recovered-request");
  await expect(f.run()).rejects.toThrow("Secure entropy is unavailable");
  expect(f.fork).not.toHaveBeenCalled();
  expect(f.open).not.toHaveBeenCalled();
  await f.run();
  expect(f.fork).toHaveBeenCalledExactlyOnceWith({
    platformAppId: "app_thirdparty",
    requestId: "recovered-request",
  });
});

it.each([
  [403, "source_private", false],
  [503, "publisher_missing", false],
  [503, "provider_unavailable", true],
  [429, undefined, true],
  [403, undefined, false],
  [408, undefined, true],
] as const)(
  "keeps HTTP %s / %s retry truth and its cause",
  (status, code, retryable) => {
    const cause = new Error("host refusal");
    const failure = appForkHttpError({
      status,
      code,
      message: "host refusal",
      cause,
    });
    expect(failure.retryable).toBe(retryable);
    expect(failure.cause).toBe(cause);
  },
);

it.each(["not JSON", JSON.stringify({ repository: "missing-app" })])(
  "retains an uncertain success reply's identity: %s",
  async (body) => {
    const f = fixture();
    f.fork.mockImplementationOnce(() =>
      readAppForkResponse(new Response(body)),
    );
    await expect(f.run()).rejects.toMatchObject({
      code: "reply_invalid",
      retryable: true,
    });
    await f.run();
    expect(f.requestId).toHaveBeenCalledOnce();
    expect(f.fork.mock.calls[0]).toEqual(f.fork.mock.calls[1]);
  },
);

it("retains the original Grove failure as a typed completion cause", async () => {
  const f = fixture();
  const cause = new Error("Grove could not connect");
  f.open.mockRejectedValueOnce(cause);
  await expect(f.run()).rejects.toBeInstanceOf(AppForkActionError);
  f.open.mockRejectedValueOnce(cause);
  await expect(f.run()).rejects.toMatchObject({
    code: "handoff_failed",
    cause,
    retryable: true,
  });
  expect(f.fork).toHaveBeenCalledOnce();
});
