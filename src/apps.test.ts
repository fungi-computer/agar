import { AppError } from "./errors.js";
import { AppOpenHost } from "./app-open-host.js";
import { describe, expect, it } from "vitest";
import * as Schema from "effect/Schema";
import { appOpenInputSchema } from "./apps.js";

describe("App opening intent", () => {
  it("accepts a bounded role and compose text", () => {
    expect(
      Schema.decodeUnknownSync(appOpenInputSchema, {
        onExcessProperty: "error",
      })({
        role: "inbox",
        intent: { kind: "compose", text: "Make me a game about…" },
      }),
    ).toEqual({
      role: "inbox",
      intent: { kind: "compose", text: "Make me a game about…" },
    });
  });

  it("rejects unknown intents and overlong drafts", () => {
    for (const intent of [
      { kind: "send", text: "not allowed" },
      { kind: "compose", text: "x".repeat(2_001) },
    ])
      expect(() =>
        Schema.decodeUnknownSync(appOpenInputSchema, {
          onExcessProperty: "error",
        })({ role: "inbox", intent }),
      ).toThrow();
  });

  it("accepts a bounded generic navigation intent", () => {
    expect(
      Schema.decodeUnknownSync(appOpenInputSchema, {
        onExcessProperty: "error",
      })({
        role: "games",
        intent: {
          kind: "navigate",
          params: [{ key: "gameId", value: "game-a" }],
        },
      }).intent.kind,
    ).toBe("navigate");
  });
});

it("opens one explicit App identity and rejects ambiguous targets", () => {
  const decode = Schema.decodeUnknownSync(appOpenInputSchema, {
    onExcessProperty: "error",
  });
  expect(
    decode({ appId: "app_game", intent: { kind: "navigate", params: [] } }),
  ).toEqual({ appId: "app_game", intent: { kind: "navigate", params: [] } });
  expect(() =>
    decode({
      appId: "app_game",
      role: "games",
      intent: { kind: "navigate", params: [] },
    }),
  ).toThrow();
});

it("offers member App calls as an optional capability with owned JSON results", async () => {
  const apps = await import("./apps.js");
  expect(apps.appsCall.id).toBe("apps.call");
  const requests: string[] = [];
  const handle = apps.appsCall.schema.parse({
    call: (appId: string, method: string, input: string) => {
      requests.push(`${appId}:${method}:${input}`);
      return Promise.resolve({ text: "hello" });
    },
  });
  await expect(handle.call("app_bonsai", "files.read", "{}")).resolves.toEqual({
    text: "hello",
  });
  expect(requests).toEqual(["app_bonsai:files.read:{}"]);
});

it("App callers cannot supply Agent opening provenance", async () => {
  const opened: unknown[] = [];
  let admissions = 0;
  const host = new AppOpenHost(
    {
      open: (input) => {
        opened.push(input);
        return Promise.resolve();
      },
      role: () => Promise.resolve(null),
    },
    {
      admit: () => {
        admissions += 1;
        return Promise.resolve();
      },
    },
  );
  for (const target of [{ appId: "inkcap" }, { role: "files" }]) {
    const forged = {
      ...target,
      intent: { kind: "navigate" as const, params: [] },
      origin: "agent" as const,
    };
    await expect(host.open(forged)).rejects.toSatisfy(
      (cause: unknown) =>
        cause instanceof AppError &&
        cause.code === "INVALID_ARGUMENT" &&
        cause.cause instanceof Schema.SchemaError,
    );
  }
  expect(admissions).toBe(0);
  expect(opened).toEqual([]);
  await expect(host.role("files")).resolves.toBeNull();
  expect(admissions).toBe(1);
});
