import { setImmediate as nextTask } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

import { agentSessionRead, openAppAgent, openAppInbox } from "./agents.js";
import { createCapabilityRegistry } from "./capabilities.js";
import { createAppInferenceTransport, llmGeneration } from "./inference.js";

// The flag lives here so the proof also collects when it runs by itself, as a
// release claim does from the repository root.
setFlagsFromString("--expose-gc");
// SAFETY: the flag above makes a new context expose V8's collector as `gc`.
const gc = runInNewContext("gc") as () => void;

// Node's Request follows its source signal only while the Request object is
// alive. A full collection between the call and the abort frees every Request
// that nothing holds, so these laws cannot pass by luck of the collector.
async function collectGarbage(): Promise<void> {
  const unheld = new WeakRef({});
  for (let pass = 0; pass < 3; pass += 1) {
    // A WeakRef's target survives until the task that made it has ended.
    await nextTask();
    gc();
  }
  expect(unheld.deref()).toBeUndefined();
}

/** A live event stream that records whether its consumer released it. */
function eventStream() {
  const released = vi.fn();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": connected\n\n"));
      },
      cancel: released,
    }),
  );
  return { response, released };
}

/** The ways a Fetch caller can name the signal that ends its request. */
const callers = {
  "init.signal": (send: typeof fetch, url: string, signal: AbortSignal) =>
    send(url, { signal }),
  "a Request alone": (send: typeof fetch, url: string, signal: AbortSignal) =>
    send(new Request(url, { signal })),
  "a Request as init": (send: typeof fetch, url: string, signal: AbortSignal) =>
    send(url, new Request(url, { signal })),
};

const cases = (
  ["init.signal", "a Request alone", "a Request as init"] as const
).flatMap((caller) =>
  (["answering", "streaming"] as const).map((during) => ({ caller, during })),
);

async function openTransport(
  kind: "agent" | "inbox",
  answer: Promise<Response>,
) {
  const handle = {
    fetch: () => answer,
    close: () => Promise.resolve(),
    [Symbol.dispose]: () => undefined,
  };
  const capabilities = createCapabilityRegistry();
  capabilities.provide(agentSessionRead, {
    open: () => Promise.resolve(handle),
    openInbox: () => Promise.resolve(handle),
  });
  return kind === "agent"
    ? openAppAgent(capabilities, { agentId: "agent_test" })
    : openAppInbox(capabilities);
}

it.each(
  (["agent", "inbox"] as const).flatMap((kind) =>
    cases.map((each) => ({ kind, ...each })),
  ),
)(
  "releases the $kind stream aborted through $caller while $during",
  async ({ kind, caller, during }) => {
    const { response, released } = eventStream();
    const host = Promise.withResolvers<Response>();
    const transport = await openTransport(kind, host.promise);
    const abort = new AbortController();
    const path = kind === "agent" ? "/sessions/main/events" : "/inbox/events";
    const pending = callers[caller](
      transport.fetch,
      `${transport.baseUrl}${path}`,
      abort.signal,
    );
    if (during === "answering") {
      await collectGarbage();
      abort.abort();
    }
    host.resolve(response);
    const reader = (await pending).body?.getReader();
    if (!reader) throw new Error("The stream has no body");
    if (during === "streaming") {
      expect((await reader.read()).done).toBe(false);
      await collectGarbage();
      abort.abort();
    }
    await nextTask();
    expect(released).toHaveBeenCalledOnce();
    await expect(reader.read()).rejects.toMatchObject({ name: "AbortError" });
    await transport.close();
  },
);

it.each(cases)(
  "closes the inference request aborted through $caller while $during",
  async ({ caller, during }) => {
    const { response } = eventStream();
    const host = Promise.withResolvers<Response>();
    const close = vi.fn(() => Promise.resolve());
    const capabilities = createCapabilityRegistry();
    capabilities.provide(llmGeneration, {
      open: () =>
        Promise.resolve({
          fetch: () => host.promise,
          close,
          [Symbol.dispose]: () => undefined,
        }),
    });
    const transport = createAppInferenceTransport(capabilities);
    const abort = new AbortController();
    const pending = callers[caller](
      transport.fetch,
      `${transport.baseURL}/models`,
      abort.signal,
    );
    if (during === "answering") {
      const aborted = expect(pending).rejects.toMatchObject({
        name: "AbortError",
      });
      await collectGarbage();
      abort.abort();
      await nextTask();
      expect(close).toHaveBeenCalledOnce();
      await aborted;
      return;
    }
    host.resolve(response);
    const reader = (await pending).body?.getReader();
    if (!reader) throw new Error("The stream has no body");
    expect((await reader.read()).done).toBe(false);
    await collectGarbage();
    abort.abort();
    await nextTask();
    expect(close).toHaveBeenCalledOnce();
    await expect(reader.read()).rejects.toMatchObject({ name: "AbortError" });
  },
);
