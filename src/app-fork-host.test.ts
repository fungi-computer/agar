import { newMessagePortRpcSession } from "@fungi.computer/capnweb";
import { AppError } from "./errors.js";
import { expect, it, vi } from "vitest";
import { AppForkHost, appsFork } from "./app-fork.js";

const forkable = () => Promise.resolve(["app_source"]);

it("re-admits every browser fork call before reaching the existing source owner", async () => {
  let allowed = true;
  const admit = vi.fn(() => Promise.resolve(allowed));
  const fork = vi.fn(() =>
    Promise.resolve({ appId: "app_new", repository: "my-copy" }),
  );
  const host = new AppForkHost({ fork, forkable }, admit);
  const input = { platformAppId: "app_source", requestId: "request-one" };
  await expect(host.fork(input)).resolves.toEqual({
    appId: "app_new",
    repository: "my-copy",
  });
  allowed = false;
  await expect(host.fork(input)).rejects.toBeInstanceOf(AppError);
  expect(admit).toHaveBeenCalledTimes(2);
  expect(fork).toHaveBeenCalledExactlyOnceWith(input);
});

it("rejects malformed or oversized input before the admission or source owner", async () => {
  const admit = vi.fn(() => Promise.resolve(true));
  const fork = vi.fn(() =>
    Promise.resolve({ appId: "app_new", repository: "my-copy" }),
  );
  const host = new AppForkHost({ fork, forkable }, admit);
  await expect(
    host.fork({ platformAppId: "app_source", requestId: "x".repeat(64) }),
  ).rejects.toThrow();
  expect(admit).not.toHaveBeenCalled();
  expect(fork).not.toHaveBeenCalled();
});

it("uses the real message-port RPC bridge and restores a revoked capability refusal", async () => {
  let allowed = true;
  const fork = vi.fn(() =>
    Promise.resolve({ appId: "app_copy", repository: "my-copy" }),
  );
  const host = new AppForkHost({ fork, forkable }, () =>
    Promise.resolve(allowed),
  );
  const channel = new MessageChannel();
  const peer = newMessagePortRpcSession(channel.port1, host);
  using client = newMessagePortRpcSession<AppForkHost>(channel.port2, {});
  try {
    const handle = appsFork.schema.parse(client);
    const input = { platformAppId: "app_source", requestId: "request-one" };
    await expect(handle.fork(input)).resolves.toEqual({
      appId: "app_copy",
      repository: "my-copy",
    });
    await expect(handle.forkable()).resolves.toEqual(["app_source"]);
    allowed = false;
    await expect(handle.forkable()).rejects.toMatchObject({
      code: "CAPABILITY_DENIED",
    });
    await expect(handle.fork(input)).rejects.toMatchObject({
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
    expect(fork).toHaveBeenCalledOnce();
  } finally {
    peer[Symbol.dispose]();
    channel.port1.close();
    channel.port2.close();
  }
});
