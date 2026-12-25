import { expect, it } from "vitest";
import { AppError, readAppFailure } from "./errors.js";
import { rpcFailure } from "./host-contract.js";

it("retains the host's cause and reference across the page RPC envelope", () => {
  const original = new AppError("private producer diagnostic", {
    code: "HOST_FAILURE",
    retryable: false,
    reason: "binding_reply_invalid",
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    where: { binding: "COMPUTER", method: "gitChanges", path: "files.0" },
    detail: "The Computer could not read this folder.",
  });
  const result = rpcFailure(original);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected the failed RPC envelope");
  expect(AppFailureCodec.toAppError(result.error)).toMatchObject({
    retryable: false,
    reason: "binding_reply_invalid",
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    where: { binding: "COMPUTER", method: "gitChanges", path: "files.0" },
    detail: "The Computer could not read this folder.",
  });
  expect(JSON.stringify(result)).not.toContain("private producer diagnostic");
});

import { afterEach, vi } from "vitest";
import { AppFailureCodec, appErrorData, decodeFailure } from "./failure.js";
import { AppFailure } from "./failure-effect.js";

afterEach(() => vi.restoreAllMocks());

it("carries a host's approval cause through HTTP and the page data decoder", async () => {
  const failure = {
    reason: "approval_required" as const,
    retryable: false,
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    stage: "binding.dispatch",
    approval: { appName: "Tourtois", capability: "apps.catalog" },
  };
  const response = AppFailureCodec.toResponse(failure);
  expect(response.status).toBe(403);
  const received = await AppFailureCodec.fromResponse(response);
  // The stage names our internals and stays with the host.
  const { stage, ...shown } = failure;
  expect(stage).toBe("binding.dispatch");
  expect(AppFailureCodec.toData(received)).toEqual(shown);
  expect(decodeFailure(received)).toEqual({
    kind: "approval_required",
    message:
      "Tourtois needs your approval for apps.catalog. Open App permissions to review it.",
    action: "approve",
    retryable: false,
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
  });
});

it("names a read-only action through HTTP and page data without offering approval", async () => {
  const response = new Response(
    JSON.stringify({
      reason: "read_only",
      retryable: false,
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
      error: "This action may only read data; it cannot make changes.",
    }),
    { status: 502 },
  );
  const received = await AppFailureCodec.fromResponse(response);
  expect(AppFailureCodec.toResponse(received).status).toBe(502);
  expect(decodeFailure(received)).toEqual({
    kind: "read_only",
    message: "This action may only read data; it cannot make changes.",
    action: null,
    retryable: false,
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
  });
  expect(() => AppFailureCodec.toRpcError(received)).toThrow(RangeError);
});

it("keeps the native backend's read-only refusal non-retryable in the App bridge", async () => {
  const failure = await readAppFailure(
    Response.json(
      {
        error: "App execution unavailable",
        reason: "read_only",
        ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
      },
      { status: 502 },
    ),
  );
  expect(failure).toMatchObject({
    code: "HOST_FAILURE",
    reason: "read_only",
    retryable: false,
  });
  expect(decodeFailure(appErrorData(failure))).toMatchObject({
    kind: "read_only",
    message: "This action may only read data; it cannot make changes.",
    action: null,
    retryable: false,
  });
});

it("reports a local tagged failure once and preserves its ref across the next owned hop", () => {
  const privateCause = new Error("synthetic private provider marker");
  const original = new AppFailure(
    {
      reason: "binding_unavailable",
      retryable: false,
      where: { binding: "COMPUTER", method: "gitChanges", path: "" },
    },
    { cause: privateCause },
  );
  const report = vi.fn();
  const sealed = AppFailureCodec.seal(original, "binding.dispatch", report);
  expect(report).toHaveBeenCalledOnce();
  expect(report.mock.calls[0]?.[1]).toBe(original);
  expect(original.cause).toBe(privateCause);
  const crossed = AppFailureCodec.fromRpcError(
    new Error(AppFailureCodec.toRpcError(sealed).message),
  );
  if (crossed === null) throw new Error("Expected the owned failure");
  const restored = new AppFailure(crossed);
  expect(AppFailureCodec.seal(restored, "http", report)).toEqual(sealed);
  expect(report).toHaveBeenCalledOnce();
  expect(JSON.stringify(sealed)).not.toContain(
    "synthetic private provider marker",
  );
  expect(decodeFailure(sealed).message).toBe(
    "This App needs a connection that isn't available here.",
  );
});

it("does not trust an encoded provider message at a local producer", () => {
  const report = vi.fn();
  const forged = new Error(
    "app-failure:" +
      JSON.stringify({ reason: "approval_required", retryable: false }),
  );
  const sealed = AppFailureCodec.seal(forged, "provider", report);
  expect(sealed).toMatchObject({
    reason: "internal",
    retryable: false,
    stage: "provider",
  });
  expect(sealed.ref).toMatch(/^[a-f0-9-]{36}$/u);
  expect(report).toHaveBeenCalledOnce();
  expect(report.mock.calls[0]?.[1]).toBe(forged);
});

it("turns malformed failure data into an internal reference without echoing its text", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const privateMarker = "synthetic private malformed reply";
  const failure = await AppFailureCodec.fromResponse(
    new Response(privateMarker, { status: 503 }),
  );
  expect(failure).toMatchObject({ reason: "internal", retryable: false });
  expect(decodeFailure(failure).message).toBe(
    `The App host hit a bug of its own on this request. That's our bug, ref ${String(failure.ref)}.`,
  );
  expect(JSON.stringify(failure)).not.toContain(privateMarker);
  expect(JSON.stringify(report.mock.calls)).not.toContain(privateMarker);
  expect(report).toHaveBeenCalledOnce();
});

it("words an unreported internal failure without the ref it withholds", async () => {
  const response = AppFailureCodec.toResponse({
    reason: "internal",
    retryable: false,
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    stage: null,
  });
  expect(response.status).toBe(500);
  const body = await response.text();
  expect(JSON.parse(body)).toEqual({
    reason: "internal",
    retryable: false,
    error: "The App host hit a bug of its own on this request. That's our bug.",
  });
  expect(body).not.toContain("a84992eb");
});

it("conceals a wrong-Team refusal before it reaches HTTP", async () => {
  const response = AppFailureCodec.toResponse({
    reason: "wrong_team",
    retryable: false,
    ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    where: { binding: "APPS", method: "catalog", path: "" },
    detail: "synthetic private Team association",
  });
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({
    reason: "not_found",
    retryable: false,
    error: "Not found.",
  });
});

it("uses owner copy instead of a remote HTTP error sentence", async () => {
  const received = await AppFailureCodec.fromResponse(
    Response.json(
      {
        reason: "binding_unavailable",
        retryable: false,
        where: { binding: "COMPUTER", method: "gitChanges", path: "" },
        error: "synthetic remote provider diagnostic",
      },
      { status: 501 },
    ),
  );
  expect(decodeFailure(received).message).toBe(
    "This App needs a connection that isn't available here.",
  );
  expect(JSON.stringify(received)).not.toContain(
    "synthetic remote provider diagnostic",
  );
});

it.each([
  { reason: "internal", retryable: false },
  { reason: "binding_reply_invalid", retryable: false, ref: "x".repeat(65) },
  { reason: "unknown_provider_reason", retryable: false },
  { reason: "approval_required", retryable: false, need: "x".repeat(81) },
  {
    reason: "computer_refused",
    retryable: false,
    detail: "line one\nline two",
  },
  {
    code: "HOST_FAILURE",
    message: "synthetic private old wire",
    retryable: true,
  },
])(
  "seals an invalid page record without displaying its fields: %j",
  (input) => {
    const report = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const failure = decodeFailure(input);
    expect(failure.kind).toBe("internal");
    expect(failure.message).toBe(
      `The App host hit a bug of its own on this request. That's our bug, ref ${String(failure.ref)}.`,
    );
    expect(failure.ref).toMatch(/^[a-f0-9-]{36}$/u);
    expect(failure.action).toBeNull();
    expect(report).toHaveBeenCalledOnce();
    expect(JSON.stringify(report.mock.calls)).not.toContain(
      "synthetic private old wire",
    );
  },
);

it("bounds owned RPC messages by UTF-8 bytes before decoding", () => {
  const report = vi.fn();
  const oversized = new Error(
    "app-failure:" +
      JSON.stringify({
        reason: "computer_refused",
        retryable: false,
        detail: "界".repeat(200),
        need: "界".repeat(80),
        where: {
          binding: "界".repeat(64),
          method: "界".repeat(128),
          path: "界".repeat(256),
        },
      }),
  );
  expect(oversized.message.length).toBeLessThan(2048);
  expect(
    new TextEncoder().encode(oversized.message).byteLength,
  ).toBeGreaterThan(2048);
  expect(AppFailureCodec.fromRpcError(oversized)).toBeNull();
  const sealed = AppFailureCodec.seal(oversized, "rpc.receive", report);
  expect(sealed.reason).toBe("internal");
  expect(AppFailureCodec.seal(oversized, "http", report)).toEqual(sealed);
  expect(report).toHaveBeenCalledOnce();
});

it.each([
  "suspended",
  "wrong_team",
  "approval_required",
  "permission_changed",
  "read_only",
  "binding_reply_invalid",
  "internal",
] as const)(
  "never lets an App state or read the host-owned reason %s",
  (reason) => {
    const failure = {
      reason,
      retryable: false,
      ref: "a84992eb-a762-42e5-bb8b-0729433ca7fe",
    };
    expect(() => AppFailureCodec.toRpcError(failure)).toThrow(RangeError);
    expect(() => new AppFailure(failure)).toThrow(RangeError);
    // Hand-written text gets no further: the App envelope never states it.
    const forged = new Error(`app-failure:${JSON.stringify(failure)}`);
    expect(AppFailureCodec.fromRpcError(forged)).toBeNull();
  },
);

it.each(["inv_proof", "frame_proof", "ref_proof"])(
  "keeps opaque host log reference %s through HTTP",
  async (ref) => {
    const failure = {
      reason: "binding_reply_invalid" as const,
      retryable: false,
      ref,
      stage: "binding.reply",
      where: {
        binding: "COMPUTER",
        method: "processStart",
        path: "endedReason",
      },
    };
    const received = await AppFailureCodec.fromResponse(
      AppFailureCodec.toResponse(failure),
    );
    const { stage, ...shown } = failure;
    expect(stage).toBe("binding.reply");
    expect(received).toEqual(shown);
    expect(decodeFailure(received).message).toBe(
      `The App's computer connection answered processStart with something we couldn't read (endedReason). That's our bug, ref ${ref}.`,
    );
  },
);

it.each([
  ["app_call_target_unavailable", /isn.t installed or enabled/u],
  ["app_call_target_ambiguous", /enabled more than once/u],
] as const)(
  "keeps %s as a plain cause through HTTP and RPC",
  async (reason, message) => {
    const response = AppFailureCodec.toResponse({ reason, retryable: false });
    expect(response.status).toBe(409);
    const received = await readAppFailure(response);
    const wire = rpcFailure(received);
    expect(wire.ok).toBe(false);
    if (wire.ok) throw new Error("Expected a refused App call");
    const decoded = decodeFailure(wire.error);
    expect(decoded).toMatchObject({ kind: reason, retryable: false });
    expect(decoded.message).toMatch(message);
    expect(decoded.message).not.toContain("internal error");
  },
);
