import { afterEach, describe, expect, it, vi } from "vitest";
import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { createCapabilityRegistry } from "./capabilities.js";
import { AppError } from "./errors.js";
import {
  computerList,
  watchComputerFiles,
  type ComputerFileChangesHandle,
} from "./computer.js";

/** A change stream that answers once with these revisions and then holds. */
function changes(
  answer: () => Response,
  log: { closed: number; requests: number },
): ComputerFileChangesHandle {
  return {
    fetch: () => {
      log.requests += 1;
      return Promise.resolve(answer());
    },
    close: () => {
      log.closed += 1;
      return Promise.resolve();
    },
    [Symbol.dispose]: () => undefined,
  };
}

function revisions(...values: number[]) {
  const encoder = new TextEncoder();
  return () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const revision of values)
            controller.enqueue(
              encoder.encode(
                `event: revision\ndata: ${JSON.stringify({ revision })}\n\n`,
              ),
            );
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
}

function directory(handle: ComputerFileChangesHandle | undefined) {
  const registry = createCapabilityRegistry();
  const list = () => Promise.reject(new Error("unexpected list"));
  if (handle === undefined) registry.provide(computerList, { list });
  else
    registry.provide(computerList, {
      list,
      changes: () => Promise.resolve(handle),
    });
  return registry;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("Computer file changes", () => {
  it("reports each revision after the first, then releases the stream", async () => {
    const log = { closed: 0, requests: 0 };
    let heard = 0;
    const stop = watchComputerFiles(
      directory(changes(revisions(7, 8, 8, 9), log)),
      () => {
        heard += 1;
      },
    );
    await settle();
    expect(heard).toBe(2);
    stop();
    await settle();
    expect(log.closed).toBe(1);
  });

  it("stays quiet and stops retrying where the host has no stream", async () => {
    const log = { closed: 0, requests: 0 };
    let heard = 0;
    const stop = watchComputerFiles(
      directory(
        changes(
          () => Response.json({ error: "Not found" }, { status: 404 }),
          log,
        ),
      ),
      () => {
        heard += 1;
      },
    );
    await settle();
    expect(heard).toBe(0);
    expect(log.requests).toBe(1);
    expect(log.closed).toBe(1);
    stop();
  });

  describe("when the Computer is busy (429)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const busy = () =>
      Response.json({ error: "Too many file change streams" }, { status: 429 });

    it("retries once, 25 s or more later, and then follows the stream", async () => {
      vi.useFakeTimers();
      const log = { closed: 0, requests: 0 };
      const answers = [busy, revisions(3, 4)];
      let heard = 0;
      const stop = watchComputerFiles(
        directory(changes(() => (answers.shift() ?? busy)(), log)),
        () => {
          heard += 1;
        },
      );
      await vi.advanceTimersByTimeAsync(24_000);
      expect(log.requests).toBe(1);
      expect(log.closed).toBe(0);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(log.requests).toBe(2);
      expect(heard).toBe(1);
      stop();
      await vi.advanceTimersByTimeAsync(0);
      expect(log.closed).toBe(1);
    });

    it("stops after a second refusal", async () => {
      vi.useFakeTimers();
      const log = { closed: 0, requests: 0 };
      const stop = watchComputerFiles(
        directory(changes(busy, log)),
        () => undefined,
      );
      await vi.advanceTimersByTimeAsync(26_000);
      expect(log.requests).toBe(2);
      expect(log.closed).toBe(1);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(log.requests).toBe(2);
      stop();
    });

    it("never retries after the caller stopped watching", async () => {
      vi.useFakeTimers();
      const log = { closed: 0, requests: 0 };
      const stop = watchComputerFiles(
        directory(changes(busy, log)),
        () => undefined,
      );
      await vi.advanceTimersByTimeAsync(1_000);
      stop();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(log.requests).toBe(1);
      expect(log.closed).toBe(1);
    });
  });

  it("stays quiet where the host refuses the stream across RPC", async () => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    // Oyster's list handle without a stream, as a Prints page reaches it.
    class ListWithoutStream extends RpcTarget {
      list(): Promise<never> {
        return Promise.reject(new Error("unexpected list"));
      }
      changes(): never {
        throw new AppError("This host has no file change stream", {
          code: "CAPABILITY_DENIED",
          retryable: false,
        });
      }
    }
    const { port1, port2 } = new MessageChannel();
    newMessagePortRpcSession(port1, new ListWithoutStream());
    const list = newMessagePortRpcSession<ListWithoutStream>(port2);
    try {
      const registry = createCapabilityRegistry();
      registry.provide(computerList, computerList.schema.parse(list));
      let heard = 0;
      const stop = watchComputerFiles(registry, () => {
        heard += 1;
      });
      await settle();
      expect(heard).toBe(0);
      expect(errors).not.toHaveBeenCalled();
      stop();
    } finally {
      port1.close();
      port2.close();
      errors.mockRestore();
    }
  });

  it("reports, never throws, when the host refuses the list handle itself", async () => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const host = {
        version: 0,
        subscribe: () => () => undefined,
        has: () => true,
        require: () => {
          throw new Error("this host lends no capability handle");
        },
      };
      let stop: () => void = () => undefined;
      // Called from a React effect: a throw here would fail the whole render.
      expect(() => {
        stop = watchComputerFiles(host, () => undefined);
      }).not.toThrow();
      await settle();
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('"operation":"computer.changes.open"'),
      );
      stop();
    } finally {
      errors.mockRestore();
    }
  });

  it("does nothing for a host whose list handle has no change stream", () => {
    expect(() => {
      watchComputerFiles(directory(undefined), () => undefined)();
    }).not.toThrow();
  });
});
