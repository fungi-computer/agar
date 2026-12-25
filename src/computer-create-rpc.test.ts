import { expect, it } from "vitest";
import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { createCapabilityRegistry } from "./capabilities.js";
import {
  computerFleetCreate,
  computerWriteFile,
  createComputerFile,
  createComputerFolder,
  describeComputerRefusal,
  readComputerCreditNeed,
  readComputerFailure,
  replaceComputerFileIfUnchanged,
  writeComputerFile,
} from "./computer.js";
import { computerRefusalMessage } from "./computer-contracts.js";
import { AppError, describeAppError, typedFailureMessage } from "./errors.js";
import {
  creditArrivingMessage,
  creditRefillingMessage,
  creditTakenBackMessages,
  isCreditCause,
  starterCreditEndedMessage,
} from "./failure.js";

/** The upload half every host hands back. */
type AppWrite = RpcTarget & {
  write(content: ReadableStream<Uint8Array>): Promise<void>;
  close(): Promise<void>;
};

/** A host with one taken path; every other create is written. */
class Write extends RpcTarget {
  constructor(
    private readonly files: Map<string, string>,
    private readonly path: string,
  ) {
    super();
  }
  async write(content: ReadableStream<Uint8Array>): Promise<void> {
    const text = await new Response(content).text();
    if (this.files.has(this.path))
      throw new AppError("Computer operation refused", {
        code: "FILE_EXISTS",
        retryable: false,
      });
    this.files.set(this.path, text);
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}
class OldHost extends RpcTarget {
  constructor(readonly files: Map<string, string>) {
    super();
  }
  open({ path }: { path: string }): AppWrite {
    return new Write(this.files, path);
  }
  mkdir(): Promise<void> {
    return Promise.resolve();
  }
  replace(): Promise<{ kind: "conflict" }> {
    return Promise.resolve({ kind: "conflict" });
  }
}
class Host extends OldHost {
  create({ path }: { path: string }): Write {
    return new Write(this.files, path);
  }
}

async function overRpc(
  host: OldHost,
  use: (
    capabilities: ReturnType<typeof createCapabilityRegistry>,
  ) => Promise<void>,
): Promise<void> {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, host);
  const stub = newMessagePortRpcSession<Host>(port2);
  const capabilities = createCapabilityRegistry();
  capabilities.provide(computerWriteFile, computerWriteFile.schema.parse(stub));
  try {
    await use(capabilities);
  } finally {
    port1.close();
    port2.close();
  }
}

it("reads a taken name as data after the refusal crosses RPC, and keeps the file", async () => {
  const files = new Map([["/taken.txt", "first"]]);
  await overRpc(new Host(files), async (capabilities) => {
    const create = (path: string) =>
      createComputerFile(
        capabilities,
        { path, content: new Blob(["second"]) },
        {},
      );
    await expect(create("/taken.txt")).resolves.toBe("exists");
    await expect(create("/new.txt")).resolves.toBe("created");
  });
  expect([...files]).toEqual([
    ["/taken.txt", "first"],
    ["/new.txt", "second"],
  ]);
});

it("fails on a host that cannot create, and writes nothing", async () => {
  const files = new Map([["/taken.txt", "first"]]);
  await overRpc(new OldHost(files), async (capabilities) => {
    await expect(
      createComputerFile(
        capabilities,
        { path: "/taken.txt", content: new Blob(["second"]) },
        {},
      ),
    ).rejects.toThrow();
  });
  expect([...files]).toEqual([["/taken.txt", "first"]]);
});

/** A host whose Computer answers every save with one refusal. */
class RefusingWrite extends RpcTarget {
  constructor(private readonly answer: () => Response) {
    super();
  }
  async write(): Promise<void> {
    throw await readComputerFailure(this.answer(), "file");
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}
class RefusingHost extends OldHost {
  constructor(private readonly answer: () => Response) {
    super(new Map());
  }
  override open(): AppWrite {
    return new RefusingWrite(this.answer);
  }
  override async mkdir(): Promise<void> {
    throw await readComputerFailure(this.answer(), "file");
  }
  override async replace(): Promise<never> {
    throw await readComputerFailure(this.answer(), "file");
  }
}

it.each([
  ["denied", 403, "This App needs permission to do that."],
  ["read_only", 400, "That folder is read-only. Choose another folder."],
  [
    "storage_full",
    400,
    "The Computer's storage is full. Delete files you don't need, then try again.",
  ],
  ["not_found", 404, "That file or folder is no longer on the Computer."],
  [
    "unsynced",
    400,
    "A machine attached to this Computer is offline, so saving could overwrite its newer changes. Reconnect it, then save again.",
  ],
  [
    "exists",
    409,
    "Something with that name is already there. Choose another name.",
  ],
  [
    "unfunded",
    402,
    "Your Team doesn't have enough credit for this. Add credit to continue.",
  ],
  // A bare 503 names no cause: it is ours, so it carries a log reference.
  [
    "unavailable",
    503,
    /^Couldn't save a\.txt: The App host hit a bug of its own on this request\. That's our bug, ref [\w-]+\.$/u,
  ],
])(
  "names the cause of a save the Computer refused as %s, after it crosses RPC",
  async (error, status, cause) => {
    await overRpc(
      new RefusingHost(() => Response.json({ error }, { status })),
      async (capabilities) => {
        for (const save of [
          () =>
            writeComputerFile(
              capabilities,
              { path: "/a.txt", content: new Blob(["b"]) },
              {},
            ),
          () =>
            replaceComputerFileIfUnchanged(
              capabilities,
              { path: "/a.txt", expectedContent: "a", content: "b" },
              {},
            ),
          () => createComputerFolder(capabilities, { path: "/a.txt" }),
        ]) {
          const failure = await save().then(
            () => null,
            (reason: unknown) => reason,
          );
          expect(failure).toBeInstanceOf(AppError);
          // A string names the exact cause; a pattern allows a fresh log reference.
          expect(typedFailureMessage("Couldn't save a.txt", failure)).toMatch(
            cause,
          );
        }
      },
    );
  },
);

it.each([
  [{ title: "Refill on its way", message: creditRefillingMessage }],
  [{ title: "Credit on its way", message: creditArrivingMessage }],
  [
    {
      title: "Starter credit ended",
      message: starterCreditEndedMessage("1", "January 8"),
      action: "billing",
    },
  ],
  [
    {
      title: "Credit on hold",
      message: creditTakenBackMessages.on_hold,
      action: "billing",
    },
  ],
  [
    {
      title: "Credit owed",
      message: creditTakenBackMessages.owed,
      action: "billing",
    },
  ],
])(
  "passes on why credit is missing, after it crosses RPC: %o",
  async (copy) => {
    await overRpc(
      new RefusingHost(() =>
        Response.json(
          { error: "unfunded", reason: copy.message },
          { status: 402 },
        ),
      ),
      async (capabilities) => {
        const failure = await createComputerFolder(capabilities, {
          path: "/a.txt",
        }).then(
          () => null,
          (reason: unknown) => reason,
        );
        expect(describeAppError(failure)).toEqual({
          ...copy,
          retryable: false,
        });
        expect(describeComputerRefusal(failure).message).toBe(copy.message);
      },
    );
  },
);

it("never gives an App the offline machine's name, even when a Computer's refusal carries it", async () => {
  await overRpc(
    new RefusingHost(() =>
      Response.json(
        { error: "unsynced", reason: "offline", machine: "levi-laptop" },
        { status: 400 },
      ),
    ),
    async (capabilities) => {
      const failure = await replaceComputerFileIfUnchanged(
        capabilities,
        { path: "/a.txt", expectedContent: "a", content: "b" },
        {},
      ).then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(failure).toBeInstanceOf(AppError);
      expect(failure).not.toHaveProperty("machine");
      expect(JSON.stringify(failure)).not.toContain("levi-laptop");
      expect(typedFailureMessage("Couldn't save a.txt", failure)).toBe(
        "Couldn't save a.txt: A machine attached to this Computer is offline, so saving could overwrite its newer changes. Reconnect it, then save again.",
      );
    },
  );
});

it.each([
  ["into_itself", "A folder can't move into itself."],
  [
    "workspace_folder",
    "The Computer's workspace folder can't be moved or deleted.",
  ],
  ["read_only", "That folder is read-only. Choose another folder."],
  [
    "storage_full",
    "The Computer's storage is full. Delete files you don't need, then try again.",
  ],
  [
    "unsynced",
    "A machine attached to this Computer is offline, so saving could overwrite its newer changes. Reconnect it, then save again.",
  ],
] as const)("words the named file refusal %s", (code, words) => {
  expect(computerRefusalMessage(code)).toBe(words);
});

/** A released host: it offers New Computer and has no word on credit. */
class Fleet extends RpcTarget {
  offers(): Promise<[]> {
    return Promise.resolve([]);
  }
  create(): Promise<never> {
    return Promise.reject(new Error("not used"));
  }
}
const need = { message: "Add credit.", billingUrl: "https://hub.test/billing" };
class BillingFleet extends Fleet {
  creditNeeded() {
    return Promise.resolve(need);
  }
}
class UnreadableFleet extends Fleet {
  creditNeeded(): Promise<null> {
    return Promise.reject(new Error("Billing could not be read (503)"));
  }
}

async function creditNeedFrom(host: Fleet) {
  const { port1, port2 } = new MessageChannel();
  newMessagePortRpcSession(port1, host);
  const capabilities = createCapabilityRegistry();
  capabilities.provide(
    computerFleetCreate,
    computerFleetCreate.schema.parse(newMessagePortRpcSession(port2)),
  );
  try {
    return await readComputerCreditNeed(capabilities);
  } finally {
    port1.close();
    port2.close();
  }
}

it("reads no credit need from a host that lacks the method", async () => {
  await expect(creditNeedFrom(new Fleet())).resolves.toBeNull();
});

it("keeps a host's answer, and its failure, about credit", async () => {
  await expect(creditNeedFrom(new BillingFleet())).resolves.toEqual(need);
  await expect(creditNeedFrom(new UnreadableFleet())).rejects.toThrow();
});

it("takes only the exact starter-credit sentence for a credit cause", () => {
  const words = starterCreditEndedMessage("1", "January 8");
  expect(isCreditCause(words)).toBe(true);
  expect(isCreditCause(words.concat(" And more."))).toBe(false);
});
