import { RpcStub, RpcTarget } from "@fungi.computer/capnweb";
import { parseVoidResult } from "./internal/schemas.js";
import { describe, expect, it, vi } from "vitest";

import { disposeRpcValue, ownedRpcValue } from "./internal/rpc-disposal.js";
import { callRpc, rpcSuccess } from "./internal/result.js";
import { rpcFetchHandleSchema } from "./internal/rpc-fetch-handle.js";

it("preserves a close failure while the transport is live", async () => {
  class Transport extends RpcTarget {
    fetch() {
      return Response.json(null);
    }
    close() {
      throw new Error("Inbox cleanup refused");
    }
  }
  using remote = new RpcStub(new Transport());
  using handle = rpcFetchHandleSchema.parse(remote);
  await expect(handle.close()).rejects.toThrow("Inbox cleanup refused");
});

describe("app SDK disposal laws", () => {
  it("LAW: result disposal is exactly once and cannot replace success", async () => {
    const dispose = vi.fn(() => {
      throw new Error("cleanup failed");
    });
    const result = disposableResult(dispose);
    await expect(
      callRpc(Promise.resolve(result), (value) => rpcSuccess(value)),
    ).resolves.toBe(result);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: result cleanup cannot replace the original parser verdict", async () => {
    const dispose = vi.fn(() => {
      throw new Error("cleanup failed");
    });
    const result = disposableResult(dispose);
    await expect(
      callRpc(Promise.resolve(result), () => {
        throw new Error("parser verdict");
      }),
    ).rejects.toMatchObject({
      cause: { message: "parser verdict" },
      code: "HOST_FAILURE",
    });
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: direct RPC value disposal is exhaustive and exactly once", () => {
    const dispose = vi.fn(() => {
      throw new Error("cleanup failed");
    });
    const value = disposableResult(dispose);
    expect(() => {
      disposeRpcValue(value);
    }).not.toThrow();
    expect(() => {
      disposeRpcValue(value);
    }).not.toThrow();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: a native stub with no `has` trap is still disposed", () => {
    const dispose = vi.fn();
    disposeRpcValue(stubWithoutHasTrap(dispose));
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: a result with no `has` trap is released after decoding", async () => {
    const dispose = vi.fn();
    const result = stubWithoutHasTrap(dispose);
    await expect(
      callRpc(Promise.resolve(result), () => rpcSuccess(7)),
    ).resolves.toBe(7);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: one typed owner releases a result once after copying its data", () => {
    const dispose = vi.fn();
    {
      using owned = ownedRpcValue(disposableResult(dispose));
      expect(owned.value.ok).toBe(true);
      owned[Symbol.dispose]();
    }
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("LAW: plain result envelopes need no disposal method", () => {
    const plain: { ok: boolean } & Partial<Disposable> = { ok: true };
    {
      using owned = ownedRpcValue(plain);
      expect(owned.value.ok).toBe(true);
    }
  });
});

/** The shape of a celld stub: a callable proxy whose `get` alone knows its
 * disposer, so `Symbol.dispose in stub` answers false. */
function stubWithoutHasTrap(dispose: () => void) {
  const callable = () => undefined;
  return new Proxy(callable, {
    get: (_target, property) =>
      property === Symbol.dispose ? dispose : undefined,
  });
}

function disposableResult(dispose: () => void) {
  return { ok: true, [Symbol.dispose]: dispose, value: undefined };
}

it("accepts native RPC disposal metadata but rejects an extra serialized key", async () => {
  class Producer extends RpcTarget {
    accepted() {
      return { ok: true, value: undefined };
    }
    extra() {
      return { ok: true, value: undefined, extra: true };
    }
  }
  using remote = new RpcStub(new Producer());
  await expect(
    callRpc(remote.accepted(), parseVoidResult),
  ).resolves.toBeUndefined();
  await expect(callRpc(remote.extra(), parseVoidResult)).rejects.toMatchObject({
    code: "PROTOCOL",
  });
});
