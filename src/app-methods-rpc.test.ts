import { expect, it } from "vitest";
import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { appMethods } from "./backend.js";
import { AppError, describeAppError } from "./errors.js";

/** A host whose first call lands while the App's delivery is still pending. */
class PendingHost extends RpcTarget {
  call(): Promise<never> {
    return Promise.reject(
      new AppError("App delivery is pending", {
        code: "DELIVERY_PENDING",
        retryable: true,
      }),
    );
  }
}

it("keeps a pending delivery's cause when an App method failure crosses RPC", async () => {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, new PendingHost());
  const stub = newMessagePortRpcSession<PendingHost>(port2);
  try {
    // The App receives the host's handle through the capability's own schema.
    const methods = appMethods.schema.parse(stub);
    const failure = await methods
      .call("listWorkflows", "{}")
      .catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      code: "DELIVERY_PENDING",
      retryable: true,
    });
    expect(describeAppError(failure).message).toBe(
      "The App hasn't finished getting ready. Try opening it again.",
    );
  } finally {
    port1.close();
    port2.close();
  }
});

/** A host whose raw stub, with no capability schema, refuses on a deadline. */
class TimedOutHost extends RpcTarget {
  read(): Promise<string> {
    return Promise.reject(
      new AppError("private host diagnostic", {
        code: "TIMEOUT",
        retryable: false,
        reason: "timed_out",
      }),
    );
  }
}

it("words an AppError's stated cause after Cap'n Web drops its class and name", async () => {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, new TimedOutHost());
  const stub = newMessagePortRpcSession<TimedOutHost>(port2);
  try {
    const failure = await stub.read().catch((cause: unknown) => cause);
    expect(failure).not.toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ name: "Error", reason: "timed_out" });
    expect(describeAppError(failure).message).toBe(
      "The App took too long to answer. Its result isn't known; check before you retry.",
    );
  } finally {
    port1.close();
    port2.close();
  }
});
