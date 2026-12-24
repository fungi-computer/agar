import { expect, it } from "vitest";
import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { AppError } from "./errors.js";
import type { AppClientRpc } from "./internal/protocol.js";
import { disconnectHost } from "./internal/disconnect-host.js";
import { disposeRpcValue } from "./internal/rpc-disposal.js";
import { rpcSuccess } from "./internal/result.js";

class DeferredClient extends RpcTarget implements AppClientRpc {
  received: Parameters<AppClientRpc["disconnect"]>[0];
  receivedCall = false;
  release:
    | ((value: Awaited<ReturnType<AppClientRpc["disconnect"]>>) => void)
    | undefined;

  disconnect(
    error?: Parameters<AppClientRpc["disconnect"]>[0],
  ): ReturnType<AppClientRpc["disconnect"]> {
    this.receivedCall = true;
    this.received = error;
    return new Promise((resolve) => {
      this.release = resolve;
    });
  }

  activateNotice() {
    return Promise.resolve(rpcSuccess(false));
  }

  recoverUnsavedText() {
    return Promise.resolve(rpcSuccess([]));
  }

  requestClose() {
    return Promise.resolve(rpcSuccess(true));
  }

  activateNavigation() {
    return Promise.resolve(rpcSuccess(false));
  }

  requestBack() {
    return Promise.resolve(rpcSuccess(false));
  }

  requestForward() {
    return Promise.resolve(rpcSuccess(false));
  }

  activateStatus() {
    return Promise.resolve(rpcSuccess(false));
  }

  updateContext() {
    return Promise.resolve(rpcSuccess(undefined));
  }
  reconfigure() {
    return Promise.resolve(rpcSuccess(undefined));
  }
  updateLifecycle() {
    return Promise.resolve(rpcSuccess(undefined));
  }
  updateReservedChords() {
    return Promise.resolve(rpcSuccess(undefined));
  }
  updateTheme() {
    return Promise.resolve(rpcSuccess(undefined));
  }
}

async function brokenDeferredDisconnect(): Promise<void> {
  const { channel, client, peer, target } = deferredClient();
  let graceful = 0;
  let disposed = 0;
  const pending = disconnectHost(
    undefined,
    () => undefined,
    {
      client,
      onGracefulDisconnect: () => {
        graceful += 1;
        return Promise.resolve();
      },
    },
    () => {
      disposed += 1;
    },
  );
  await eventually(() => target.receivedCall);
  disposeRpcValue(peer);
  await expect(pending).rejects.toMatchObject({ code: "HOST_FAILURE" });
  expect(graceful).toBe(0);
  expect(disposed).toBe(1);
  target.release?.(rpcSuccess(undefined));
  expect(disposed).toBe(1);
  disposeRpcValue(client);
  channel.port1.close();
  channel.port2.close();
}

function deferredClient() {
  const channel = new MessageChannel();
  const target = new DeferredClient();
  const client = newMessagePortRpcSession<AppClientRpc>(channel.port1);
  const peer = newMessagePortRpcSession(channel.port2, target);
  return { channel, client, peer, target };
}

async function deferredDisconnectError(): Promise<void> {
  const { channel, client, peer, target } = deferredClient();
  let graceful = 0;
  let disposed = 0;
  const error = new AppError("terminal", {
    code: "HOST_FAILURE",
    retryable: false,
  });
  const pending = disconnectHost(
    error,
    () => undefined,
    {
      client,
      onGracefulDisconnect: () => {
        graceful += 1;
        return Promise.resolve();
      },
    },
    () => {
      disposed += 1;
    },
  );
  await eventually(() => target.receivedCall);
  expect(target.received).toMatchObject({
    reason: "internal",
    retryable: false,
    stage: "app.rpc",
  });
  expect(target.received?.ref).toMatch(/^[a-f0-9-]{36}$/u);
  expect(JSON.stringify(target.received)).not.toContain("terminal");
  expect(graceful).toBe(0);
  expect(disposed).toBe(0);
  target.release?.(rpcSuccess(undefined));
  await pending;
  expect(graceful).toBe(1);
  expect(disposed).toBe(1);
  disposeRpcValue(peer);
  disposeRpcValue(client);
  channel.port1.close();
  channel.port2.close();
}

it(
  "LAW: deferred disconnect carries the bounded error before terminal effects",
  deferredDisconnectError,
);

it(
  "LAW: a broken deferred disconnect rejects once and ignores the late response",
  brokenDeferredDisconnect,
);

async function eventually(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 20 && !predicate(); attempt++)
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(predicate()).toBe(true);
}
