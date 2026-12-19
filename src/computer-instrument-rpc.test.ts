import { expect, it } from "vitest";
import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { createCapabilityRegistry } from "./capabilities.js";
import {
  computerInstrumentControl,
  describeComputerRefusal,
  startInstrumentComputer,
  readComputerFailure,
} from "./computer.js";
import { AppError } from "./errors.js";

const stated =
  "Your Computer didn't start: the cloud container runtime is not enabled on this host.";

/** A host whose Wake fails with the cause the Computer stated. */
class RefusingHost extends RpcTarget {
  async start(): Promise<{ state: "running" }> {
    throw await readComputerFailure(
      Response.json(
        {
          error: "boot_failed",
          reason: "the cloud container runtime is not enabled on this host.",
        },
        { status: 503 },
      ),
    );
  }
}

it("keeps a Computer host's stated cause when its Wake failure crosses RPC", async () => {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, new RefusingHost());
  const stub = newMessagePortRpcSession<RefusingHost>(port2);
  try {
    // Cap'n Web delivers a plain Error: its class and name do not cross.
    const raw: unknown = await stub.start().catch((cause: unknown) => cause);
    expect(raw).toBeInstanceOf(Error);
    expect(raw).not.toBeInstanceOf(AppError);
    const capabilities = createCapabilityRegistry();
    capabilities.provide(computerInstrumentControl, {
      start: () => stub.start(),
      stop: () => Promise.reject(new Error("unused")),
      setInternetAccess: () => Promise.reject(new Error("unused")),
      detachLocal: () => Promise.reject(new Error("unused")),
    });
    const failure = await startInstrumentComputer(capabilities).catch(
      (cause: unknown) => cause,
    );
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      code: "COMPUTER_REFUSED",
      reason: "computer_refused",
      retryable: false,
      detail: stated,
    });
    // The window words it from the host's stated cause, never as undescribed.
    expect(describeComputerRefusal(failure).message).toBe(stated);
  } finally {
    port1.close();
    port2.close();
  }
});
