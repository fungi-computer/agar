import * as z from "zod";
import { inspect } from "node:util";
import { afterEach, expect, it, vi } from "vitest";
import { AppError } from "./errors.js";
import { reportCatchFailure } from "./failure.js";

afterEach(() => vi.restoreAllMocks());

const marker = "synthetic-private-cause-marker";
const nested = new Error(`Nested I/O failure ${marker}`);
const failure = new Error(`Operation failed ${marker}`, { cause: nested });

it.each([failure, marker])(
  "Agar reporter records safe cause facts without private text (case %#)",
  (cause) => {
    const report = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    reportCatchFailure("fixture.read", cause);
    expect(report).toHaveBeenCalledOnce();
    const entry: unknown = JSON.parse(String(report.mock.calls[0]?.[0]));
    if (cause instanceof Error) {
      expect(entry).toMatchObject({
        cause: {
          kind: "error",
          name: "Error",
          cause: { kind: "error", name: "Error" },
        },
      });
      expect(cause.cause).toBe(nested);
      expect(cause.stack).toBe(failure.stack);
    } else expect(entry).toHaveProperty("cause", { kind: "non-error" });
    expect(entry).toHaveProperty(
      "ref",
      expect.stringMatching(/^[a-f0-9-]{36}$/u),
    );
    expect(JSON.stringify(report.mock.calls)).toContain("fixture.read");
    expect(JSON.stringify(report.mock.calls)).not.toContain(marker);
    expect(inspect(report.mock.calls, { depth: null })).not.toContain(marker);
    expect(
      report.mock.calls
        .flatMap((args: unknown[]) => args)
        .map(String)
        .join(" "),
    ).not.toContain(marker);
  },
);

it("names an owned failure code and never a free-form message", () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const refusal = Object.assign(new Error(`secret ${marker}`), {
    code: "unavailable",
  });
  reportCatchFailure("fixture.read", refusal);
  reportCatchFailure(
    "fixture.read",
    Object.assign(new Error("x"), { code: `leaks ${marker}` }),
  );
  expect(JSON.parse(String(report.mock.calls[0]?.[0]))).toMatchObject({
    source: "agar",
    operation: "fixture.read",
    failureKind: "Error",
    code: "unavailable",
  });
  expect(JSON.stringify(report.mock.calls)).not.toContain(marker);
});

const logLine = z.record(z.string(), z.json());

it("names an AppError's closed code and a plain subject, never its message", () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const refusal = new AppError(`secret ${marker}`, {
    code: "COMMAND_NOT_DECLARED",
    retryable: false,
  });
  reportCatchFailure("fixture.sync", refusal, "app_inkcap/go-to-file");
  reportCatchFailure("fixture.sync", refusal, `app_inkcap/leaks ${marker}`);
  reportCatchFailure(
    "fixture.sync",
    Object.assign(new Error("x"), { code: "NOT_AN_APP_CODE" }),
  );
  // The same refusal reports once: its second report keeps the first ref.
  const lines = report.mock.calls.map(([entry]) =>
    logLine.parse(JSON.parse(String(entry))),
  );
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({
    source: "agar",
    operation: "fixture.sync",
    failureKind: "Error",
    reason: "command_not_declared",
    code: "COMMAND_NOT_DECLARED",
    subject: "app_inkcap/go-to-file",
  });
  expect(lines[1]).toMatchObject({
    source: "agar",
    operation: "fixture.sync",
    failureKind: "Error",
    reason: "internal",
  });
  expect(lines[1]).not.toHaveProperty("code");
  expect(lines[1]).not.toHaveProperty("subject");
  expect(JSON.stringify(report.mock.calls)).not.toContain(marker);
});
