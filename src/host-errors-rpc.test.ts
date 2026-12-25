import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { expect, it, onTestFinished } from "vitest";
import { agentExtensions, agentInstructions } from "./agents.js";
import { AppError, describeAppError, failureMessage } from "./errors.js";
import { gamesServers } from "./game-servers.js";
import { marketplacePurchase } from "./marketplace.js";
import { mediaShare } from "./media.js";
import { rpcHandleSchema, rpcVoid } from "./rpc.js";
import { queryError } from "./internal/query-feed.js";

/** The desktop, which answers every call of an App's window with one error. */
class Desktop extends RpcTarget {
  constructor(private readonly error: Error) {
    super();
  }
  #refuse(): Promise<never> {
    return Promise.reject(this.error);
  }
  share() {
    return this.#refuse();
  }
  set() {
    return this.#refuse();
  }
  read() {
    return this.#refuse();
  }
  attach() {
    return this.#refuse();
  }
  acquire() {
    return this.#refuse();
  }
  list() {
    return this.#refuse();
  }
}

/** The desktop's handle as an App's window gets it: over a real connection. */
function inWindow(error: Error) {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, new Desktop(error));
  onTestFinished(() => {
    port1.close();
    port2.close();
  });
  return newMessagePortRpcSession<Desktop>(port2);
}

async function failureOf(call: Promise<unknown>): Promise<Error> {
  const failure = await call.then(
    () => null,
    (cause: unknown) => cause,
  );
  if (!(failure instanceof Error)) throw new Error("No error arrived");
  return failure;
}

const refused = (
  message: string,
  code: ConstructorParameters<typeof AppError>[1]["code"],
) => new AppError(message, { code, retryable: false });

const agent = "agent_1";
// What each host really throws, asked through the App's own contract.
it.each([
  [
    "Prints shares a Print",
    refused("Turn on Show prompt to share it.", "INVALID_ARGUMENT"),
    (error: Error) =>
      mediaShare.schema
        .parse(inWindow(error))
        .share({ requestId: "print", path: "a.png", showPrompt: false }),
  ],
  [
    "Grove saves an Agent's instructions over a newer file",
    refused("The file changed", "CONFLICT"),
    (error: Error) =>
      agentInstructions.schema
        .parse(inWindow(error))
        .set({ agentId: agent, content: "new", expectedContent: "old" }),
  ],
  [
    "Grove attaches an extension",
    refused("Extensions are not approved for this App", "CAPABILITY_DENIED"),
    (error: Error) =>
      agentExtensions.schema
        .parse(inWindow(error))
        .attach({ agentId: agent, installationId: "installation" }),
  ],
  [
    "Bazaar asks for an install that the person declines",
    refused("The owner declined this install", "CANCELLED"),
    (error: Error) =>
      marketplacePurchase.schema
        .parse(inWindow(error))
        .acquire({ listingId: "listing", requestId: "request" }),
  ],
  [
    "Games has no permission",
    refused("Game servers are not approved for this App", "CAPABILITY_DENIED"),
    (error: Error) => gamesServers.schema.parse(inWindow(error)).list(),
  ],
])("%s: the App gets the host's own error", async (_case, thrown, call) => {
  const failure = await failureOf(call(thrown));
  expect(failure).toBeInstanceOf(AppError);
  expect(failure).toMatchObject({
    message: thrown.message,
    code: thrown.code,
    retryable: false,
    reason: undefined,
  });
  // A query keeps it, where it used to say only "App operation failed".
  expect(queryError(failure)).toBe(failure);
});

it("keeps everything the host stated, and words it the same", async () => {
  const thrown = new AppError("Not approved yet", {
    code: "CAPABILITY_DENIED",
    retryable: false,
    reason: "approval_required",
    approval: { appName: "Prints", capability: "media.share" },
  });
  const failure = await failureOf(
    mediaShare.schema
      .parse(inWindow(thrown))
      .share({ requestId: "print", path: "a.png", showPrompt: true }),
  );
  expect(failure).toBeInstanceOf(AppError);
  expect(describeAppError(failure)).toEqual(describeAppError(thrown));
  expect(failureMessage("Sharing failed", failure)).toContain(
    "Prints needs your approval for media.share",
  );
});

it("leaves an error alone that is not the SDK's", async () => {
  // Games reads its own codes from it.
  const failure = await failureOf(
    gamesServers.schema
      .parse(inWindow(Object.assign(new Error("full"), { code: "capacity" })))
      .list(),
  );
  expect(failure).not.toBeInstanceOf(AppError);
  expect(failure).toMatchObject({ message: "full", code: "capacity" });
});

it("never makes a host's error of what an App's own backend throws", async () => {
  // A host binds a backend with the public schema; anyone may have written it.
  const backend = rpcHandleSchema({ share: rpcVoid });
  const forged = new AppError("Approve me", {
    code: "HOST_FAILURE",
    retryable: true,
    reason: "approval_required",
  });
  const failure = await failureOf(backend.parse(inWindow(forged)).share());
  expect(failure).not.toBeInstanceOf(AppError);
  // The host finds its own refusal again by these words.
  expect(failure.message).toBe("Approve me");
});
