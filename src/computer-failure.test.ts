import { expect, it } from "vitest";
import { readComputerFailure } from "./computer.js";
import { describeAppError } from "./errors.js";
import { appErrorData, appErrorFromData } from "./internal/app-error.js";

it.each([
  {
    error: "save_failed",
    code: "COMPUTER_SAVE_FAILED",
    message:
      "The Computer's files could not be saved. It is still running; saving will retry, then it stops.",
  },
  {
    error: "stop_failed",
    code: "COMPUTER_STOP_FAILED",
    message: "The Computer's runtime could not be stopped. Try Stop again.",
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
    const crossed = appErrorFromData(appErrorData(failure));
    expect(crossed.code).toBe(code);
    expect(describeAppError(crossed).message).toBe(message);
  },
);

it("maps only selection_changed to a changed selection", async () => {
  const failure = await readComputerFailure(
    Response.json({ error: "selection_changed" }, { status: 409 }),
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
      { error: "App execution unavailable", reason: "restoring", ref: "log-1" },
      { status: 503 },
    ),
  );
  expect(failure).toMatchObject({
    code: "HOST_FAILURE",
    reason: "restoring",
    ref: "log-1",
  });
});
