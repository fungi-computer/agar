import { ComputerReadFileHost } from "../src/computer-read-file-host.js";
import { expect, it, vi } from "vitest";
import { createCapabilityRegistry } from "../src/capabilities.js";
import {
  computerReadFile,
  describeComputerRefusal,
  readComputerFile,
} from "../src/computer.js";
import { AppError } from "../src/errors.js";
import { computerSavedCopyHeader } from "../src/computer-contracts.js";

it("carries explicit display purpose through the native host and original fallback", async () => {
  const queries: URLSearchParams[] = [];
  const host = new ComputerReadFileHost((query) => {
    queries.push(query);
    return Promise.resolve(
      queries.length === 1
        ? new Response(null, { status: 503 })
        : new Response("saved picture", {
            headers: { [computerSavedCopyHeader]: "1" },
          }),
    );
  });
  const capabilities = createCapabilityRegistry();
  capabilities.provide(computerReadFile, host);
  const saved = vi.fn();
  const file = await readComputerFile(
    capabilities,
    { path: "/photo.png", purpose: "display" },
    { resize: { width: 512 }, onSavedCopy: saved },
  );
  expect(await file.text()).toBe("saved picture");
  expect(queries.map((query) => query.get("purpose"))).toEqual([
    "display",
    "display",
  ]);
  expect(saved).toHaveBeenCalledOnce();
});

function reader(response: () => Promise<Response>) {
  const capabilities = createCapabilityRegistry();
  const close = vi.fn(() => Promise.resolve());
  const dispose = vi.fn();
  const open = vi.fn(() =>
    Promise.resolve({
      response,
      close,
      [Symbol.dispose]: dispose,
    }),
  );
  capabilities.provide(computerReadFile, { open });
  return { capabilities, open, close, dispose };
}

it.each([413, 429, 503, "timeout"] as const)(
  "falls back once from preview %s and closes both reads",
  async (failure) => {
    let reads = 0;
    const fixture = reader(() => {
      if (reads++ === 0) {
        if (failure === "timeout")
          return Promise.reject(
            new DOMException("preview deadline", "TimeoutError"),
          );
        return Promise.resolve(
          Response.json(
            { error: failure === 413 ? "too_large" : "unavailable" },
            { status: failure },
          ),
        );
      }
      return Promise.resolve(new Response("original"));
    });
    const file = await readComputerFile(
      fixture.capabilities,
      { path: "/photo.png" },
      { resize: { width: 512, format: "webp" } },
    );
    expect(await file.text()).toBe("original");
    expect(fixture.open.mock.calls).toEqual([
      [{ path: "/photo.png", resize: { width: 512, format: "webp" } }],
      [{ path: "/photo.png" }],
    ]);
    expect(fixture.close).toHaveBeenCalledTimes(2);
    expect(fixture.dispose).toHaveBeenCalledTimes(2);
  },
);

it("does not automatically retry a failed original fallback even when retryable", async () => {
  const fixture = reader(() =>
    Promise.resolve(new Response(null, { status: 503 })),
  );
  await expect(
    readComputerFile(
      fixture.capabilities,
      { path: "/photo.png" },
      {
        resize: { width: 512 },
      },
    ),
  ).rejects.toMatchObject({ code: "HOST_FAILURE", retryable: true });
  expect(fixture.open).toHaveBeenCalledTimes(2);
});

it.each([400, 403, 404, 500])(
  "does not fall back from preview %s",
  async (status) => {
    const fixture = reader(() =>
      Promise.resolve(new Response(null, { status })),
    );
    await expect(
      readComputerFile(
        fixture.capabilities,
        { path: "/photo.png" },
        {
          resize: { width: 512 },
        },
      ),
    ).rejects.toThrow();
    expect(fixture.open).toHaveBeenCalledTimes(1);
  },
);

it("does not retry an original read", async () => {
  const fixture = reader(() =>
    Promise.resolve(new Response(null, { status: 503 })),
  );
  await expect(
    readComputerFile(fixture.capabilities, { path: "/photo.png" }, {}),
  ).rejects.toThrow();
  expect(fixture.open).toHaveBeenCalledTimes(1);
});

it("does not fall back after caller cancellation", async () => {
  const controller = new AbortController();
  const reason = new DOMException("cancelled", "AbortError");
  const fixture = reader(() => {
    controller.abort(reason);
    return Promise.resolve(new Response(null, { status: 503 }));
  });
  await expect(
    readComputerFile(
      fixture.capabilities,
      { path: "/photo.png" },
      {
        resize: { width: 512 },
        signal: controller.signal,
      },
    ),
  ).rejects.toBe(reason);
  expect(fixture.open).toHaveBeenCalledTimes(1);
});

it.each([401, 403])(
  "reports denied native response %s without fallback",
  async (status) => {
    const fixture = reader(() =>
      Promise.resolve(new Response(null, { status })),
    );
    await expect(
      readComputerFile(
        fixture.capabilities,
        { path: "/photo.png" },
        { resize: { width: 512 } },
      ),
    ).rejects.toMatchObject({ code: "CAPABILITY_DENIED", retryable: false });
    expect(fixture.open).toHaveBeenCalledTimes(1);
  },
);

it("the shared host aborts an in-flight native read when its mount closes", async () => {
  const mount = new AbortController();
  const host = new ComputerReadFileHost((_query, { signal }) => {
    signal.throwIfAborted();
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          reject(new DOMException("Mount closed", "AbortError"));
        },
        { once: true },
      );
    });
  }, mount.signal);
  const read = await host.open({
    path: "/photo.png",
    resize: { width: 512, format: "webp" },
  });
  const response = read.response();
  mount.abort();
  await expect(response).rejects.toMatchObject({ name: "AbortError" });
  await read.close();
});

it("the shared host preserves native cache and content headers on refused reads", async () => {
  const response = Response.json(
    { error: "unavailable" },
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
  const host = new ComputerReadFileHost(() => Promise.resolve(response));
  const read = await host.open({ path: "/photo.png", resize: { width: 512 } });
  try {
    expect(await read.response()).toBe(response);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  } finally {
    await read.close();
  }
});

it("tells a showing read the Computer\u2019s own reason, after the original fallback", async () => {
  const reason = "Couldn\u2019t reach your Computer. Try again.";
  const fixture = reader(() =>
    Promise.resolve(
      Response.json({ error: "unavailable", reason }, { status: 503 }),
    ),
  );
  await expect(
    readComputerFile(
      fixture.capabilities,
      { path: "/photo.png", purpose: "display" },
      { resize: { width: 512 } },
    ),
  ).rejects.toMatchObject({ code: "COMPUTER_REFUSED", detail: reason });
  expect(fixture.open).toHaveBeenCalledTimes(2);
});

it.each([
  {
    path: "/movie.mp4",
    body: { error: "unavailable", state: "starting" },
    sentence: "Your Computer is starting.",
    retryable: true,
  },
  {
    path: "/voice.mp3",
    body: {
      error: "unavailable",
      reason: "Couldn’t reach your Computer. Try again.",
    },
    sentence: "Couldn’t reach your Computer. Try again.",
    retryable: true,
  },
  {
    path: "/original.png",
    body: { error: "boot_failed", reason: "The restore stalled." },
    sentence: "Your Computer didn't start: The restore stalled.",
    retryable: false,
  },
  {
    path: "/movie.mp4",
    body: { error: "capacity", reason: "There is no room right now." },
    sentence: "There is no room right now.",
    retryable: false,
  },
])(
  "keeps the Computer's stated $body.error sentence for ordinary read $path",
  async ({ path, body, sentence, retryable }) => {
    const fixture = reader(() =>
      Promise.resolve(Response.json(body, { status: 503 })),
    );
    const failure: unknown = await readComputerFile(
      fixture.capabilities,
      { path },
      {},
    ).catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      code: "COMPUTER_REFUSED",
      retryable,
      detail: sentence,
    });
    expect(describeComputerRefusal(failure).message).toBe(sentence);
    expect(fixture.open).toHaveBeenCalledOnce();
    expect(fixture.close).toHaveBeenCalledOnce();
    expect(fixture.dispose).toHaveBeenCalledOnce();
  },
);
