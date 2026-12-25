import { AppGitStorageFullError } from "./errors.js";
import { appBackendRefusalSchema } from "./failure.js";
import { restoringAppError } from "./internal/app-error-restore.js";
import { describe, expect, it, vi } from "vitest";
import { AppFailureCodec, appErrorData } from "./failure.js";
import * as z from "zod";
import { MediaGenerationError, mediaGenerationFailureSchema } from "./media.js";
import {
  AppError,
  AppStorageFullError,
  describeAppError,
  failureCause,
  failureMessage,
  typedFailureMessage,
  NetworkRequestError,
  readAppFailure,
  type AppErrorCode,
  type ErrorDescription,
} from "./errors.js";
import { appFailureReasons } from "./failure.js";
import {
  describeFailure,
  isHostOwnedReason,
  type AppFailureReason,
} from "./internal/failure-core.js";

describe("describeAppError", () => {
  it("keeps a storage quota's cause without prescribing payment or an automatic retry", () => {
    const cause = new Error("database or disk is full");
    const error = new AppStorageFullError(cause);
    expect(error.cause).toBe(cause);
    expect(error).toBeInstanceOf(AppError);
    expect(describeAppError(error)).toMatchObject({
      message:
        "This App's storage is full. A Team owner can add credit for more space.",
      retryable: false,
    });
    expect(error.code).toBe("APP_STORAGE_FULL");
    expect(describeAppError(error)).not.toHaveProperty("action");
  });
  it.each([
    {
      code: "APP_CONFIGURATION_FAILED",
      retryable: true,
      description: {
        title: "Couldn't load the App",
        message:
          "The App's configuration could not be loaded. Try opening it again.",
        retryable: true,
        action: "retry",
      },
    },
    {
      code: "SELECTION_CHANGED",
      retryable: false,
      description: {
        title: "Selection changed",
        message:
          "The selection changed during this request. Reopen the App to continue.",
        retryable: false,
        action: "reconnect",
      },
    },
    {
      code: "DESKTOP_OBSERVATION_LIMIT_REACHED",
      retryable: false,
      description: {
        title: "Desktop observation limit reached",
        message:
          "This desktop already has 24 active observations. Close one before adding another.",
        retryable: false,
      },
    },
  ] as const)(
    "keeps $code causes across the host error boundary",
    ({ code, retryable, description }) => {
      const crossed = AppFailureCodec.toAppError(
        appErrorData(new AppError("private diagnostic", { code, retryable })),
      );
      expect(describeAppError(crossed)).toEqual(description);
      expect(failureCause(crossed)).not.toContain("host doesn't offer");
    },
  );
  it("describes unsupported host features without offering permission grants", () => {
    const fromHost = new AppError("Computer choice is unavailable", {
      code: "HOST_UNSUPPORTED",
      retryable: false,
    });
    const crossed = AppFailureCodec.toAppError(appErrorData(fromHost));
    expect(crossed).toMatchObject({ code: "HOST_UNSUPPORTED" });
    expect(describeAppError(crossed)).toEqual({
      title: "Not available here",
      message: "That isn't available here. The App may need an update.",
      retryable: false,
    });
  });
  it("keeps unfunded capacity out of backend refusal reasons", () => {
    expect(
      appBackendRefusalSchema.safeParse({
        error: "App execution unavailable",
        reason: "unfunded_capacity_full",
      }).success,
    ).toBe(false);
  });
  it("names unfunded capacity with a reopen remedy, without payment or an automatic retry", async () => {
    const received = Object.assign(new Error("capacity"), {
      code: "DELIVERY_REFUSED",
      reason: "unfunded_capacity_full",
      retryable: false,
    });
    const decoded = await restoringAppError(() =>
      Promise.reject(received),
    ).catch((cause: unknown) => cause);
    expect(describeAppError(decoded)).toEqual({
      title: "App slots are in use",
      message:
        "The free App slots are all in use. Try opening the App again in a minute.",
      retryable: false,
    });
  });
  it("round-trips a delivery capacity refusal with its cause and terminal retry policy", () => {
    const original = new AppError("delivery refused", {
      code: "DELIVERY_REFUSED",
      retryable: false,
    });
    const decoded = AppFailureCodec.toAppError(appErrorData(original));
    expect(decoded).toMatchObject({
      code: "DELIVERY_REFUSED",
      retryable: false,
    });
    expect(describeAppError(decoded)).toMatchObject({
      title: "App delivery refused",
      message:
        "Fungi is busy right now. Try opening the App again in a minute.",
      retryable: false,
    });
  });
  it("round-trips pending delivery through the SDK's ordinary error decoder", () => {
    const original = new AppError("delivery pending", {
      code: "DELIVERY_PENDING",
      retryable: true,
    });
    expect(AppFailureCodec.toAppError(appErrorData(original))).toMatchObject({
      code: "DELIVERY_PENDING",
      retryable: true,
    });
  });
  it("describes pending delivery from the separately bundled shell without losing retry truth", () => {
    const fromHostBundle = Object.assign(new Error("private host detail"), {
      name: "AppError",
      code: "DELIVERY_PENDING",
      retryable: true,
    });
    expect(describeAppError(fromHostBundle)).toEqual({
      title: "App delivery pending",
      message: "The App hasn't finished getting ready. Try opening it again.",
      retryable: true,
      action: "retry",
    });
  });
  it("uses approved permission copy for a typed write denial, not the unknown fallback", () => {
    const diagnostic = "The Computer denied this write.";
    const denial = new AppError(diagnostic, {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });

    expect(describeAppError(denial)).toEqual({
      title: "Access needed",
      message: "This App needs permission to do that.",
      retryable: false,
      action: "grant",
    });
    expect(describeAppError(new Error(diagnostic))).toEqual({
      title: "The App failed",
      message: "The App failed on this request and didn't say why. Try again.",
      retryable: false,
    });
  });

  const recovery: readonly {
    code: AppErrorCode;
    action?: ErrorDescription["action"];
  }[] = [
    { code: "CANCELLED" },
    { code: "CAPABILITY_DENIED", action: "grant" },
    { code: "CAPABILITY_REVOKED", action: "grant" },
    { code: "COMMAND_NOT_DECLARED" },
    { code: "CONFLICT" },
    { code: "DISCONNECTED", action: "reconnect" },
    { code: "FILE_TOO_LARGE" },
    { code: "HOST_FAILURE" },
    { code: "IDENTITY", action: "reconnect" },
    { code: "INSUFFICIENT_CREDIT", action: "billing" },
    { code: "INVALID_ARGUMENT" },
    { code: "PROTOCOL" },
    { code: "SAFETY_FILTER_REFUSED" },
    { code: "SELECTION_CHANGED", action: "reconnect" },
    { code: "SETUP_REQUIRED", action: "setup" },
    { code: "TIMEOUT" },
  ];

  it.each(recovery)(
    "replaces $code diagnostics with copy and preserves retry truth",
    ({ code, action }) => {
      for (const retryable of [false, true]) {
        const error = new AppError("private operation details", {
          code,
          retryable,
          cause: new Error("private nested details"),
        });
        const description = describeAppError(error);
        expect(description.title.length).toBeGreaterThan(0);
        expect(description.message.length).toBeGreaterThan(0);
        expect(JSON.stringify(description)).not.toContain("private");
        expect(description.retryable).toBe(retryable);
        expect(description.action).toBe(
          action ?? (retryable ? "retry" : undefined),
        );
        expect(error.message).toBe("private operation details");
        expect(error.cause).toEqual(new Error("private nested details"));
      }
    },
  );

  it("names what a missing setup needs and sends the person to setup", () => {
    const missing = new AppError("private provider binding", {
      code: "SETUP_REQUIRED",
      retryable: false,
      need: "a model",
    });
    expect(describeAppError(missing)).toEqual({
      title: "Setup needed",
      message: "This needs a model first.",
      action: "setup",
      retryable: false,
    });
    // The need crosses the host RPC boundary with the code.
    const crossed = AppFailureCodec.toAppError(appErrorData(missing));
    expect(crossed).toMatchObject({ code: "SETUP_REQUIRED", need: "a model" });
    expect(describeAppError(crossed).message).toBe("This needs a model first.");
  });

  it("falls back to plain setup copy when the need is absent or out of contract", () => {
    for (const need of [undefined, "", "x".repeat(81)]) {
      const error = new AppError("x", {
        code: "SETUP_REQUIRED",
        retryable: false,
        ...(need !== undefined && { need }),
      });
      expect(describeAppError(error).message).toBe("This needs setup first.");
    }
    // A malformed need on the wire is refused, never half-trusted.
    const failure = AppFailureCodec.toAppError(
      AppFailureCodec.fromData({
        reason: "setup_required",
        retryable: false,
        need: "x".repeat(81),
      }),
    );
    expect(failure).toMatchObject({ code: "HOST_FAILURE", reason: "internal" });
    expect(failure.ref).toMatch(/^[a-f0-9-]{36}$/u);
  });

  it("accepts SETUP_REQUIRED from Media hosts and keeps the need", () => {
    const failure = mediaGenerationFailureSchema.parse({
      message: "private binding name",
      stage: "admission",
      code: "SETUP_REQUIRED",
      need: "an image provider",
      retryable: false,
    });
    const error = new MediaGenerationError(failure);
    expect(error.need).toBe("an image provider");
    expect(describeAppError(error)).toEqual({
      title: "Setup needed",
      message: "This needs an image provider first.",
      action: "setup",
      retryable: false,
    });
  });

  it("offers Billing for typed credit exhaustion and names the credit cause", () => {
    expect(
      describeAppError(
        new AppError("private balance", {
          code: "INSUFFICIENT_CREDIT",
          retryable: false,
        }),
      ),
    ).toEqual({
      title: "Out of credit",
      message:
        "Your Team doesn't have enough credit for this. Add credit to continue.",
      action: "billing",
      retryable: false,
    });
  });

  it("describes a refused generation without claiming the prompt alone caused it", () => {
    const failure = mediaGenerationFailureSchema.parse({
      message: "private provider diagnostics",
      stage: "provider",
      code: "SAFETY_FILTER_REFUSED",
      retryable: false,
    });
    const error = new MediaGenerationError(failure);
    expect(error.code).toBe("SAFETY_FILTER_REFUSED");
    expect(error.stage).toBe("provider");
    expect(describeAppError(error)).toEqual({
      title: "Generation refused",
      message:
        "The model refused this generation. Change the prompt or reference image and send again.",
      retryable: false,
    });
  });

  it.each([
    [
      "MEDIA_PROVIDER_FAILURE",
      "The model couldn't complete this generation, and it may still have been charged. Change the prompt or model and send again.",
    ],
    [
      "MEDIA_PROVIDER_FAILURE_UNCHARGED",
      "The model couldn't complete this generation. You weren't charged. Change the prompt or model and send again.",
    ],
  ] as const)(
    "decodes %s without guessing billing or transience from 3030",
    (code, message) => {
      const failure = mediaGenerationFailureSchema.parse({
        message: "private provider diagnostics",
        stage: "provider",
        code,
        retryable: false,
        provider: { category: "Error", code: 3030 },
      });
      expect(describeAppError(new MediaGenerationError(failure))).toEqual({
        title: "Generation failed",
        message,
        retryable: false,
      });
    },
  );

  it("does not infer typed authority or retryability from unknown failures", () => {
    const unknownFailures: readonly unknown[] = [
      undefined,
      null,
      "private thrown details",
      42,
      new Error("private exception details"),
      new Error("private wrapper", {
        cause: new AppError("private nested denial", {
          code: "CAPABILITY_DENIED",
          retryable: true,
        }),
      }),
      {
        code: "CAPABILITY_DENIED",
        message: "private wire details",
        retryable: true,
      },
    ];
    const fallback = describeAppError(undefined);
    for (const cause of unknownFailures) {
      expect(describeAppError(cause)).toEqual(fallback);
    }
    expect(fallback.retryable).toBe(false);
    expect(fallback.action).toBeUndefined();
    expect(JSON.stringify(fallback)).not.toContain("private");
  });

  it("overrides copy for one code without changing recovery policy or other calls", () => {
    const error = new AppError("private denial", {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
    const original = describeAppError(error);
    const copy = {
      title: "Allow image access",
      message: "Allow this App to read images.",
    };
    expect(describeAppError(error, { CAPABILITY_DENIED: copy })).toEqual({
      ...copy,
      retryable: false,
      action: "grant",
    });
    expect(describeAppError(error)).toEqual(original);
    expect(describeAppError(error, { TIMEOUT: copy })).toEqual(original);
  });

  it("does not claim a timed out request failed or made no changes", () => {
    const result = describeAppError(
      new AppError("private timeout", { code: "TIMEOUT", retryable: false }),
    );
    expect(result.message).toContain("outcome isn't known");
    expect(result.action).toBeUndefined();
  });
});

describe("a host's stated failure reason", () => {
  const stated = (body: Readonly<Record<string, string>>, status = 503) =>
    readAppFailure(Response.json(body, { status }));

  it("words every reason with its own plain cause, never the code's generic line", () => {
    const generic = describeAppError(
      new AppError("x", { code: "HOST_FAILURE", retryable: true }),
    ).message;
    for (const reason of appFailureReasons) {
      const described = describeAppError(
        new AppError("x", {
          code: "HOST_FAILURE",
          retryable: false,
          reason,
          ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
        }),
      );
      expect(described.message).not.toBe(generic);
      expect(described.message).not.toContain("stopped answering");
    }
    expect(new Set(appFailureReasons).size).toBe(appFailureReasons.length);
  });

  it("says a Team being restored is coming back and offers a retry", () => {
    const described = describeAppError(
      new AppError("x", {
        code: "HOST_FAILURE",
        retryable: true,
        reason: "restoring",
      }),
    );
    expect(described.message).toBe(
      "This Team's Apps are being restored from storage. Try again in a minute.",
    );
    expect(described.action).toBe("retry");
  });

  it("says a starting shard is starting, not restoring, and offers a retry", () => {
    const described = describeAppError(
      new AppError("x", {
        code: "HOST_FAILURE",
        retryable: true,
        reason: "starting",
      }),
    );
    expect(described.message).toBe(
      "Your Apps are starting. Try again in a moment.",
    );
    expect(described.message).not.toContain("restored");
    expect(described.action).toBe("retry");
  });

  it("says a full host is at capacity, to try again, with a retry", () => {
    const described = describeAppError(
      new AppError("x", {
        code: "HOST_FAILURE",
        retryable: true,
        reason: "capacity",
      }),
    );
    expect(described.message).toBe(
      "Fungi is busy right now. Try opening the App again in a minute.",
    );
    expect(described.action).toBe("retry");
  });

  it("says Team permissions being updated is temporary and offers a retry", () => {
    const described = describeAppError(
      new AppError("x", {
        code: "HOST_FAILURE",
        retryable: true,
        reason: "permissions_updating",
      }),
    );
    expect(described.message).toBe(
      "This Team's permissions are being updated. Try again in a minute.",
    );
    expect(described.action).toBe("retry");
  });

  it("says a database that can't be reached is no bug of ours, and only a host may say so", async () => {
    const stated = AppFailureCodec.toResponse({
      reason: "database_unavailable",
      retryable: true,
    });
    expect(stated.status).toBe(503);
    const described = describeAppError(await readAppFailure(stated));
    expect(described.message).toBe(
      "We can't reach our database right now. Try again in a moment.",
    );
    expect(described.action).toBe("retry");
    expect(isHostOwnedReason("database_unavailable")).toBe(true);
  });

  it("shows the ref only for causes that are ours, once", () => {
    const worded = (reason: (typeof appFailureReasons)[number]) =>
      describeAppError(
        new AppError("x", {
          code: "HOST_FAILURE",
          retryable: false,
          reason,
          ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
        }),
      ).message;
    expect(worded("binding_reply_invalid")).toBe(
      "One of the App's connections returned an answer we couldn't read. That's our bug, ref a84992eb-a762-42e5-bb8b-0729433ca7fe.",
    );
    expect(worded("backend_error")).toBe(
      "The App's own code failed on this request (ref a84992eb-a762-42e5-bb8b-0729433ca7fe).",
    );
    expect(worded("internal")).toBe(
      "The App host hit a bug of its own on this request. That's our bug, ref a84992eb-a762-42e5-bb8b-0729433ca7fe.",
    );
    expect(worded("timed_out")).toBe(
      "The App took too long to answer. Its result isn't known; check before you retry.",
    );
  });

  it("keeps where for an unreferenced binding reply without a second report", () => {
    const report = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const described = describeAppError(
        new AppError("x", {
          code: "HOST_FAILURE",
          retryable: false,
          reason: "binding_reply_invalid",
          where: { binding: "COMPUTER", method: "gitChanges", path: "files.0" },
        }),
      );
      expect(described.message).toBe(
        "The App's computer connection answered gitChanges with something we couldn't read (files.0). That's our bug.",
      );
      expect(report).not.toHaveBeenCalled();
    } finally {
      report.mockRestore();
    }
  });

  it("seals a reason outside the closed vocabulary as internal", () => {
    const malformed = Object.assign(new Error("private"), {
      name: "AppError",
      code: "HOST_FAILURE",
      retryable: true,
      reason: "something_a_newer_host_invented",
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    });
    expect(describeAppError(malformed).message).toMatch(
      /^The App host hit a bug of its own on this request\. That's our bug, ref [a-f0-9-]{36}\.$/u,
    );
  });

  it("retains Team App unavailability as a retryable stated cause", async () => {
    const error = await stated({
      error: "App execution unavailable",
      reason: "unavailable",
    });
    expect(error).toMatchObject({
      code: "HOST_FAILURE",
      reason: "unavailable",
      retryable: true,
    });
    expect(describeAppError(error).title).toBe("App access unavailable");
  });

  it("reads a timed out refusal as a non-retryable timeout with its words", async () => {
    const error = await stated({
      error: "App execution unavailable",
      reason: "timed_out",
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    });
    expect(error).toMatchObject({
      code: "TIMEOUT",
      retryable: false,
      reason: "timed_out",
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    });
    expect(describeAppError(error).message).toBe(
      "The App took too long to answer. Its result isn't known; check before you retry.",
    );
  });

  it("reads a cancelled request as a cancellation, not a failure", async () => {
    const error = await stated(
      { error: "App execution unavailable", reason: "cancelled" },
      499,
    );
    expect(error).toMatchObject({ code: "CANCELLED", retryable: false });
    expect(describeAppError(error).message).toBe(
      "This request was cancelled before it finished. Start it again if you still want it.",
    );
  });

  it("reads permission and internal causes", async () => {
    expect(
      await stated({
        error: "App execution unavailable",
        reason: "permission_changed",
      }),
    ).toMatchObject({
      code: "CAPABILITY_REVOKED",
      reason: "permission_changed",
    });
    const internal = await stated({
      error: "App execution unavailable",
      reason: "internal",
      ref: "ebf93774-e050-4da9-b8f4-c34455a9db2a",
    });
    expect(internal).toMatchObject({ code: "HOST_FAILURE", retryable: true });
    expect(describeAppError(internal).message).toBe(
      "The App host hit a bug of its own on this request. That's our bug, ref ebf93774-e050-4da9-b8f4-c34455a9db2a.",
    );
  });

  it("seals a body that states no reason as internal, reported once", async () => {
    for (const response of [
      Response.json({ error: "nope" }, { status: 502 }),
      Response.json(
        { error: "App execution unavailable", reason: "made_up" },
        { status: 502 },
      ),
      new Response("<html>private upstream</html>", { status: 502 }),
    ]) {
      const report = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      try {
        const error = await readAppFailure(response);
        expect(error.reason).toBe("internal");
        expect(describeAppError(error).message).toMatch(
          /^The App host hit a bug of its own on this request\. That's our bug, ref [a-f0-9-]{36}\.$/u,
        );
        expect(describeAppError(error).message).not.toContain("private");
        expect(report).toHaveBeenCalledOnce();
      } finally {
        report.mockRestore();
      }
    }
  });
});

describe("failureCause", () => {
  it("words an App error's stated cause without a final period", () => {
    expect(
      failureCause(
        new AppError("private", {
          code: "TIMEOUT",
          retryable: true,
        }),
      ),
    ).toBe("The request didn't respond in time. Its outcome isn't known yet");
    expect(
      failureCause(
        new AppError("private balance", {
          code: "INSUFFICIENT_CREDIT",
          retryable: false,
        }),
      ),
    ).toBe(
      "Your Team doesn't have enough credit for this. Add credit to continue",
    );
  });
  it("says a request that never arrived failed on the network", () => {
    expect(failureCause(new NetworkRequestError())).toBe(
      "The network request failed. Check your connection",
    );
  });
  it("keeps an engine error's internals off the screen", () => {
    const hidden = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    for (const [cause, said] of [
      [new TypeError("x is not a function"), "This page hit a bug"],
      [new SyntaxError("Unexpected token < in JSON"), "This page hit a bug"],
      [new TypeError("Failed to fetch"), "The network request failed"],
      [new DOMException("signal timed out", "TimeoutError"), "too long"],
    ] as const) {
      expect(failureCause(cause)).toContain(said);
      expect(failureCause(cause)).not.toContain(cause.message);
    }
    expect(hidden).toHaveBeenCalled();
    hidden.mockRestore();
  });
  it("says the browser refused, never that the page has a bug", () => {
    const hidden = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    for (const [name, said] of [
      ["NotAllowedError", "The browser blocked it."],
      ["SecurityError", "The browser blocked it."],
      ["QuotaExceededError", "storage for this site is full"],
    ] as const) {
      const words = failureCause(new DOMException("private", name));
      expect(words).toContain(said);
      expect(words).not.toMatch(/bug|Reload|private/u);
    }
    hidden.mockRestore();
  });
  it("says the connection failed for every dropped connection", () => {
    const hidden = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    for (const words of [
      "network error",
      "fetch failed",
      "Error in input stream",
      "The shared event connection failed",
      "The shared event connection ended before an answer",
    ])
      expect(failureCause(new TypeError(words))).toBe(
        "The network request failed. Check your connection",
      );
    hidden.mockRestore();
  });
  it("never prints a schema failure's issue list", () => {
    const failure = z.object({ state: z.literal("open") }).safeParse({});
    expect(failure.success).toBe(false);
    expect(failureCause(failure.error)).toBe(
      "The answer came back in a form this page couldn't read. Reload it",
    );
  });
  it("states a plain error's own message, bounded", () => {
    expect(failureCause(new Error("Agent store is read-only."))).toBe(
      "Agent store is read-only",
    );
    expect(failureCause(new Error("x".repeat(500)))).toHaveLength(201);
  });
  it("says it does not know why when nothing states a reason", () => {
    for (const cause of [undefined, "boom", new Error("  ")])
      expect(failureCause(cause)).toBe("We don't know why. Try again");
  });
  it("punctuates once when a caller appends a sentence", () => {
    for (const cause of [
      new AppError("private", { code: "TIMEOUT", retryable: true }),
      new NetworkRequestError(),
    ])
      expect(
        `${failureMessage("Could not open this Session", cause)} Try again.`,
      ).not.toContain("..");
  });
  it("puts what failed before why", () => {
    expect(
      failureMessage(
        "The conversation could not be started",
        new Error("No model is connected"),
      ),
    ).toBe("The conversation could not be started: No model is connected.");
  });
});

describe("typedFailureMessage", () => {
  it("states a typed App error's cause", () => {
    expect(
      typedFailureMessage(
        "That action did not finish",
        new AppError("private", { code: "TIMEOUT", retryable: true }),
      ),
    ).toBe(
      "That action did not finish: The request didn't respond in time. Its outcome isn't known yet.",
    );
  });
  it("never prints an untyped error's private text", () => {
    const message = typedFailureMessage(
      "That action did not finish",
      new Error("EACCES /secret/path"),
    );
    expect(message).toBe(
      "That action did not finish: We don't know why. Try again.",
    );
    expect(message).not.toContain("secret");
  });
});

it("names the App and capability when its binding needs approval", async () => {
  const failure = await readAppFailure(
    Response.json(
      {
        error: "App execution unavailable",
        reason: "approval_required",
        approval: { appName: "Tourtois", capability: "team.shell" },
      },
      { status: 403 },
    ),
  );
  expect(failure.code).toBe("CAPABILITY_DENIED");
  expect(describeAppError(failure)).toMatchObject({
    message:
      "Tourtois needs your approval for team.shell. Open App permissions to review it.",
    action: "grant",
    retryable: false,
  });
});

it("keeps the ref a host already logged for its own crash, reporting nothing again", async () => {
  const reported = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  const failure = await readAppFailure(
    AppFailureCodec.toResponse({
      reason: "internal",
      retryable: false,
      ref: "a849c7b2-5d3e-4f1a-9b6c-0e2d4f6a8b1c",
      stage: "request",
    }),
  );
  expect(failure).toMatchObject({
    reason: "internal",
    ref: "a849c7b2-5d3e-4f1a-9b6c-0e2d4f6a8b1c",
  });
  expect(describeAppError(failure).message).toBe(
    "The App host hit a bug of its own on this request. That's our bug, ref a849c7b2-5d3e-4f1a-9b6c-0e2d4f6a8b1c.",
  );
  expect(reported).not.toHaveBeenCalled();
  reported.mockRestore();
});

it("says only what is known about a host failure that states no reason", () => {
  expect(
    describeAppError(
      new AppError("private host text", {
        code: "HOST_FAILURE",
        retryable: false,
      }),
    ).message,
  ).toBe(
    "The server failed and didn't record why. Try again; if it repeats, report the time and what you clicked.",
  );
});

it("describes an unimplemented host binding without a host failure or retry", async () => {
  const failure = await readAppFailure(
    Response.json(
      {
        error: "App execution unavailable",
        reason: "not_offered",
        where: { binding: "COMPUTER", method: "gitChanges", path: "" },
      },
      { status: 501 },
    ),
  );
  expect(failure.code).toBe("HOST_UNSUPPORTED");
  expect(failure.where).toMatchObject({ method: "gitChanges" });
  expect(describeAppError(failure)).toMatchObject({
    message: "That isn't available here. The App may need an update.",
    retryable: false,
  });
  expect(
    describeAppError(
      new AppError("x", {
        code: "HOST_UNSUPPORTED",
        retryable: false,
        reason: "not_offered",
      }),
    ).message,
  ).toBe("This App doesn't offer that.");
});

it("carries Git storage measurements through the ordinary App RPC error decoder", () => {
  const failure = new AppGitStorageFullError({
    usedBytes: 8388608,
    writeBytes: 1,
    limitBytes: 8388608,
  });
  const restored = AppFailureCodec.toAppError(appErrorData(failure));
  expect(restored).toBeInstanceOf(AppGitStorageFullError);
  expect(restored.cause).toEqual({
    store: "git",
    usedBytes: 8388608,
    writeBytes: 1,
    limitBytes: 8388608,
  });
  expect(restored.code).toBe("APP_STORAGE_FULL");
  expect(describeAppError(restored).message).toBe(
    "This App's storage is full. A Team owner can add credit for more space.",
  );
  expect(describeAppError(restored).message).not.toMatch(/bytes|MiB|[0-9]/u);
  expect(describeAppError(restored)).not.toHaveProperty("action");
});

it("reads a request the host refused in its stated reason, never as our bug", async () => {
  const reported = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  const refused = await readAppFailure(
    AppFailureCodec.toResponse({
      reason: "invalid_argument",
      retryable: false,
    }),
  );
  expect(refused).toMatchObject({
    code: "INVALID_ARGUMENT",
    reason: "invalid_argument",
    retryable: false,
  });
  expect(refused.ref).toBeUndefined();
  expect(reported).not.toHaveBeenCalled();
  reported.mockRestore();
});

it("says a Computer's own refusal sentence once it crosses as an AppError", () => {
  expect(
    describeAppError(
      new AppError("The Computer refused", {
        code: "COMPUTER_REFUSED",
        retryable: false,
        reason: "computer_refused",
        detail: "The disk is locked by another save.",
      }),
    ),
  ).toMatchObject({
    title: "Computer refused the request",
    message: "The disk is locked by another save.",
  });
});

describe("terminal deadlines", () => {
  it.each([
    ["shell_silent", "The shell didn't answer."],
    [
      "terminal_connection_timeout",
      "The terminal connection didn't answer within 90 seconds.",
    ],
  ] as const)("words %s with its own cause", (reason, message) => {
    const description = describeAppError(
      new AppError("private transport text", {
        code: "TIMEOUT",
        retryable: true,
        reason,
      }),
    );
    expect(description).toMatchObject({ message, retryable: true });
  });
});

it("carries storage and capacity as their own HTTP causes, without a payment hint", async () => {
  const storage = new AppStorageFullError(
    new Error("database or disk is full"),
  );
  const response = AppFailureCodec.toResponse(appErrorData(storage));
  expect(response.status).toBe(507);
  const restored = await readAppFailure(response);
  expect(restored.code).toBe("APP_STORAGE_FULL");
  expect(describeAppError(restored)).not.toHaveProperty("action");
  const capacity = Object.assign(new Error("capacity"), {
    code: "DELIVERY_REFUSED",
    reason: "unfunded_capacity_full",
    retryable: false,
  });
  const refused: unknown = await restoringAppError(() =>
    Promise.reject(capacity),
  ).catch((cause: unknown) => cause);
  expect(AppFailureCodec.toResponse(appErrorData(refused)).status).toBe(503);
  expect(describeAppError(refused)).not.toHaveProperty("action");
});

it("says for every media failure what happened to the money", () => {
  const said = (reason: AppFailureReason) =>
    describeFailure({ reason, retryable: false }).message;
  for (const reason of appFailureReasons.filter((name) =>
    name.startsWith("media_"),
  )) {
    expect(said(reason)).not.toMatch(/\bMedia\b|media host|retained/u);
    if (!reason.startsWith("media_provider"))
      expect(said(reason)).toMatch(/charge|nothing was made/u);
  }
});
