import { expect, it } from "vitest";
import {
  readComputerFailure,
  openComputerTerminal,
  computerTerminal,
  describeComputerRefusal,
} from "./computer.js";
import { AppError, describeAppError } from "./errors.js";
import { AppFailureCodec, appErrorData } from "./failure.js";

it.each([
  {
    error: "computer_unresponsive",
    code: "COMPUTER_UNRESPONSIVE",
    message:
      "The Computer stopped responding. Try again or ask its owner to restart it.",
  },
  {
    error: "save_failed",
    code: "COMPUTER_SAVE_FAILED",
    message:
      "The Computer's files could not be saved. It is still running. Saving is tried again, and it stops once every file is saved.",
  },
  {
    error: "files_not_saved",
    code: "COMPUTER_REFUSED",
    message:
      "Some files can't be saved right now, so this Computer is still running. Stop it on the Computers page, which shows which files.",
  },
  {
    error: "stop_failed",
    code: "COMPUTER_STOP_FAILED",
    message: "The Computer did not stop. Press Stop again.",
  },
])(
  "preserves $error before generic host failure decoding",
  async ({ error, code, message }) => {
    const failure = await readComputerFailure(
      Response.json(
        { error, message: "private guest output" },
        { status: 503 },
      ),
    );
    expect(failure.code).toBe(code);
    expect(describeAppError(failure).message).toBe(message);
    const crossed = AppFailureCodec.toAppError(appErrorData(failure));
    expect(crossed.code).toBe(code);
    expect(describeAppError(crossed).message).toBe(message);
  },
);

it("says what to do when an App lacks Manage Computers", async () => {
  const failure = await readComputerFailure(
    Response.json({ error: "manage_not_allowed" }, { status: 403 }),
  );
  const crossed = AppFailureCodec.toAppError(appErrorData(failure));
  expect(crossed).toMatchObject({
    code: "COMPUTER_REFUSED",
    reason: "computer_refused",
    retryable: false,
  });
  expect(describeAppError(crossed).message).toBe(
    "This App isn't allowed to manage your Computers. Turn on Manage Computers in the App's permissions. If it isn't listed there, update the App first.",
  );
});

it("names a native selection_changed refusal", async () => {
  const failure = await readComputerFailure(
    Response.json({ error: "selection_changed" }, { status: 409 }),
  );
  expect(failure.code).toBe("SELECTION_CHANGED");
});

it("names a selection_changed App failure", async () => {
  const failure = await readComputerFailure(
    AppFailureCodec.toResponse({
      reason: "selection_changed",
      retryable: false,
    }),
  );
  expect(failure.code).toBe("SELECTION_CHANGED");
});

it.each(["request_conflict", "computer_team_conflict", "unknown_conflict"])(
  "names Computer %s as a refusal carrying the host's code, not a file or selection cause",
  async (error) => {
    const failure = await readComputerFailure(
      Response.json({ error }, { status: 409 }),
    );
    expect(failure.code).toBe("COMPUTER_REFUSED");
    expect(failure.message).toBe(`Computer operation refused (${error})`);
    expect(describeAppError(failure).message).not.toMatch(/changed|selection/u);
  },
);

it("an empty or non-JSON 409 is a neutral refusal too", async () => {
  expect(
    (await readComputerFailure(new Response(null, { status: 409 }))).code,
  ).toBe("COMPUTER_REFUSED");
  expect(
    (await readComputerFailure(Response.json({}, { status: 409 }))).code,
  ).toBe("COMPUTER_REFUSED");
});

it("retains generic host failure reasons and references", async () => {
  const failure = await readComputerFailure(
    Response.json(
      {
        error: "App execution unavailable",
        reason: "restoring",
        ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
      },
      { status: 503 },
    ),
  );
  expect(failure).toMatchObject({
    code: "HOST_FAILURE",
    reason: "restoring",
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
  });
});

it("names a missing process replay header as a refusal across RPC", async () => {
  const failure = await readComputerFailure(
    Response.json({ error: "idempotency_key_required" }, { status: 400 }),
  );
  expect(failure.code).toBe("PROCESS_REQUEST_ID_REQUIRED");
  for (const error of [
    failure,
    AppFailureCodec.toAppError(appErrorData(failure)),
  ]) {
    expect(describeAppError(error)).toMatchObject({
      title: "Process start refused",
      message:
        "The process was not started because its request ID is missing. Reopen the App and try again.",
      retryable: false,
    });
  }
});

it.each(["open", "information"])(
  "restores the terminal refusal crossing RPC at %s",
  async (at) => {
    const { createCapabilityRegistry } = await import("./capabilities.js");
    const reason =
      "This Computer is local-only and has no terminal. Use Commands instead.";
    // Cap'n Web preserves the fields but reconstructs a plain Error.
    const received = Object.assign(new Error(reason), {
      code: "COMPUTER_REFUSED",
      retryable: false,
      detail: reason,
    });
    const capabilities = createCapabilityRegistry();
    capabilities.provide(computerTerminal, {
      open: () =>
        at === "open"
          ? Promise.reject(received)
          : Promise.resolve({
              output: () => Promise.resolve(new ReadableStream<Uint8Array>()),
              input: () => Promise.resolve(new WritableStream<Uint8Array>()),
              information: () => Promise.reject(received),
              resize: () => Promise.resolve(),
              close: () => Promise.resolve(),
              [Symbol.dispose]: () => undefined,
            }),
    });
    const failure = await openComputerTerminal(capabilities, {
      cols: 80,
      rows: 24,
    }).catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      name: "AppError",
      code: "COMPUTER_REFUSED",
      retryable: false,
      detail: reason,
    });
    expect(describeComputerRefusal(failure).message).toBe(reason);
  },
);

it("passes a stable pane key on every terminal attempt", async () => {
  const { createCapabilityRegistry } = await import("./capabilities.js");
  const capabilities = createCapabilityRegistry();
  const attempts: unknown[][] = [];
  capabilities.provide(computerTerminal, {
    open: (...args) => {
      attempts.push(args);
      return Promise.reject(
        new AppError("Hub unavailable", {
          code: "HOST_FAILURE",
          retryable: true,
        }),
      );
    },
  });
  for (const cols of [80, 100]) {
    await expect(
      openComputerTerminal(
        capabilities,
        { cols, rows: 24 },
        { session: "pane-a" },
      ),
    ).rejects.toMatchObject({ code: "HOST_FAILURE" });
  }
  expect(attempts).toEqual([
    [{ cols: 80, rows: 24 }, "pane-a"],
    [{ cols: 100, rows: 24 }, "pane-a"],
  ]);
});

it.each(["shell_silent", "terminal_connection_timeout"] as const)(
  "keeps %s through terminal RPC",
  async (reason) => {
    const { createCapabilityRegistry } = await import("./capabilities.js");
    const capabilities = createCapabilityRegistry();
    capabilities.provide(computerTerminal, {
      open: () =>
        Promise.reject(
          Object.assign(new Error("private transport text"), {
            code: "TIMEOUT",
            reason,
            retryable: true,
          }),
        ),
    });
    const response = AppFailureCodec.toResponse({ reason, retryable: true });
    expect(response.status).toBe(504);
    expect(await AppFailureCodec.fromResponse(response)).toMatchObject({
      reason,
      retryable: true,
    });
    await expect(
      openComputerTerminal(capabilities, { cols: 80, rows: 24 }),
    ).rejects.toMatchObject({
      name: "AppError",
      code: "TIMEOUT",
      reason,
      retryable: true,
    });
  },
);

it.each([
  ["suspended", 403],
  ["denied", 403],
  ["lease_expired", 409],
] as const)("keeps the Computer panel's %s reason", async (error, status) => {
  const failure = await readComputerFailure(
    Response.json({ error }, { status }),
  );
  expect(failure.reason).toBe(error);
});

it("gives self-hosted Oyster's refused Stop the same words, without the names", async () => {
  const failure = await readComputerFailure(
    Response.json(
      {
        error: "unsaved_files",
        unsavedFiles: { paths: ["/workspace/secret.db"], total: 1 },
      },
      { status: 409 },
    ),
  );
  expect(describeAppError(failure).message).toBe(
    "Some files can't be saved right now, so this Computer is still running. Stop it on the Computers page, which shows which files.",
  );
});
