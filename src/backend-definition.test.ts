import { defineAppGill } from "./gills.js";
import * as gillDefinitions from "./gills.js";
const memberCaller = {
  scope: { kind: "team" as const, teamId: "team_fixture" },
  computerId: null,
  actor: { kind: "member" as const, memberId: "member_fixture" },
};
import type { GillResponse } from "@fungi.computer/gills";
import type { AppMethodCallContext } from "@fungi.computer/puffball/app-method-runtime";
import { buildAppDeclaration, buildAppApi } from "./backend-declaration.js";
import { resultRows } from "./method-presentation.js";
import { describe, expect, expectTypeOf, test, vi } from "vitest";
import {
  AppMethodFault,
  AppMethodRefusal,
  unstatedRefusal,
  type AppMethodReply,
} from "./method-refusal.js";
import * as z from "zod";
import * as Schema from "effect/Schema";
import { createHash } from "node:crypto";
import {
  appBuildJsonSchema,
  appApiReservedMethodNames,
  createAppBuild,
} from "@fungi.computer/puffball/app";
import { parseArtifactRef, parseSha256Digest } from "@fungi.computer/puffball";
import {
  appApproval,
  appApprovalSummarySchema,
  appPrecheckResultSchema,
  defineAppBackend,
  defineAppMethod,
  appEventEmitResultSchema,
  pending,
  type Pending,
  type AppBackendMethod,
} from "./backend-definition.js";

test("EVENTS.emit keeps its native void acknowledgement", () => {
  expect(appEventEmitResultSchema.safeParse(undefined)).toEqual({
    success: true,
    data: undefined,
  });
  for (const reply of [null, {}, { error: "not_granted" }])
    expect(appEventEmitResultSchema.safeParse(reply).success).toBe(false);
});

describe("typed App backend exports", () => {
  test("signs the declared tool family without executing its methods", () => {
    const handler = vi.fn(() => ({}));
    const backend = defineAppBackend({
      toolFamily: {
        name: "flows",
        list: "listWorkflowTools",
        call: "runWorkflow",
      },
      methods: {
        listWorkflowTools: defineAppMethod({
          description: "List published tools",
          effect: "read",
          requires: [],
          hidden: true,
          input: z.strictObject({}),
          output: z.strictObject({}),
          handler,
        }),
        runWorkflow: defineAppMethod({
          description: "Run a published Workflow",
          effect: "write",
          requires: ["workflow.run"],
          input: z.strictObject({}),
          output: z.strictObject({}),
          handler,
        }),
      },
    });
    const api = buildAppApi(backend);
    expect(api).toMatchObject({
      toolFamily: {
        name: "flows",
        list: "listWorkflowTools",
        call: "runWorkflow",
      },
    });
    expect(
      buildAppDeclaration(backend, {
        capabilities: ["workflow.run"],
        handlers: [],
        roles: [],
      }).api,
    ).toEqual(api);
    expect(handler).not.toHaveBeenCalled();
  });
  test("projects a finished call into its row through one generated hidden read method", async () => {
    const backend = defineAppBackend({
      methods: {
        generate: defineAppMethod({
          description: "Make one panel",
          effect: "external",
          requires: [],
          input: z.strictObject({ model: z.string() }),
          output: z.strictObject({ printId: z.string(), path: z.string() }),
          present: {
            verb: "made",
            rows: resultRows,
            row: ({ input, output }) => ({
              id: output.printId,
              title: "Prints made this panel",
              detail: input.model,
              media: { path: output.path, format: "fungi:image" },
              open: { params: [{ key: "print", value: output.printId }] },
            }),
          },
          handler: () => ({ printId: "p1", path: "/a.png" }),
        }),
        plain: defineAppMethod({
          description: "No presentation",
          effect: "read",
          requires: [],
          input: z.strictObject({}),
          output: z.strictObject({}),
          handler: () => ({}),
        }),
      },
    });
    const api = buildAppApi(backend);
    expect(api.methods.generate).toHaveProperty("present", { verb: "made" });
    expect(api.methods.plain).not.toHaveProperty("present");
    expect(api.methods.present).toMatchObject({
      effect: "read",
      hidden: true,
      requires: [],
    });
    await expect(
      backend.call(
        "present",
        {
          method: "generate",
          input: { model: "Flux" },
          output: { printId: "p1", path: "/a.png" },
        },
        undefined,
        memberCaller,
      ),
    ).resolves.toEqual({
      id: "p1",
      title: "Prints made this panel",
      detail: "Flux",
      media: { path: "/a.png", format: "fungi:image" },
      open: { params: [{ key: "print", value: "p1" }] },
    });
    await expect(
      backend.call(
        "present",
        { method: "plain", input: {}, output: {} },
        undefined,
        memberCaller,
      ),
    ).rejects.toThrow("Undeclared App presentation");
    await expect(
      backend.call(
        "present",
        { method: "generate", input: {}, output: {} },
        undefined,
        memberCaller,
      ),
    ).rejects.toThrow();
  });
  test("keeps runtime and declared result-row bounds on the canonical decoder", async () => {
    for (const [title, accepted] of [
      ["Panel", true],
      ["", false],
      ["x".repeat(4097), false],
    ] as const) {
      const decode = vi.fn(resultRows.decode);
      const row = { id: "p1", title };
      const backend = defineAppBackend({
        methods: {
          make: defineAppMethod({
            description: "Make a panel",
            effect: "read",
            requires: [],
            input: z.strictObject({}),
            output: z.strictObject({}),
            present: {
              verb: "made",
              rows: { ...resultRows, decode },
              row: () => row,
            },
            handler: () => ({}),
          }),
        },
      });
      const declaration = buildAppApi(backend).methods.present;
      const declared = z.fromJSONSchema(declaration.output);
      expect(declared.safeParse(row).success).toBe(accepted);
      const output = backend.call(
        "present",
        { method: "make", input: {}, output: {} },
        undefined,
        memberCaller,
      );
      if (accepted) await expect(output).resolves.toEqual(row);
      else await expect(output).rejects.toThrow();
      expect(decode).toHaveBeenCalledTimes(1);
    }
  });
  test("refuses extra result-row fields at the runtime and declaration boundaries", async () => {
    const row = { id: "p1", title: "Panel", unexpected: "private value" };
    const backend = defineAppBackend({
      methods: {
        make: defineAppMethod({
          description: "Make a panel",
          effect: "read",
          requires: [],
          input: z.strictObject({}),
          output: z.strictObject({}),
          present: { verb: "made", rows: resultRows, row: () => row },
          handler: () => ({}),
        }),
      },
    });
    const declaration = buildAppApi(backend).methods.present;
    expect(z.fromJSONSchema(declaration.output).safeParse(row).success).toBe(
      false,
    );
    await expect(
      backend.call(
        "present",
        { method: "make", input: {}, output: {} },
        undefined,
        memberCaller,
      ),
    ).rejects.toThrow();
  });
  test("regenerates the presentation method when a backend is rebuilt from another's methods", () => {
    const first = defineAppBackend({
      methods: {
        a: defineAppMethod({
          description: "Presents",
          effect: "read",
          requires: [],
          input: z.strictObject({}),
          output: z.strictObject({}),
          present: {
            verb: "ran",
            rows: resultRows,
            row: () => ({ id: "x", title: "x" }),
          },
          handler: () => ({}),
        }),
      },
    });
    const rebuilt = defineAppBackend({ methods: first.methods });
    expect(Object.keys(buildAppApi(rebuilt).methods).sort()).toEqual([
      "a",
      "present",
    ]);
  });
  test("keeps the generated presentation method name reserved", () => {
    const method = defineAppMethod({
      description: "Presents",
      effect: "read",
      requires: [],
      input: z.strictObject({}),
      output: z.strictObject({}),
      present: {
        verb: "ran",
        rows: resultRows,
        row: () => ({ id: "x", title: "x" }),
      },
      handler: () => ({}),
    });
    expect(() =>
      defineAppBackend({ methods: { a: method, present: method } }),
    ).toThrow("reserved");
  });
  test("projects hidden discovery metadata without changing direct method validation", async () => {
    const method = defineAppMethod({
      description: "Rebuild internal copies",
      effect: "read",
      requires: [],
      hidden: true,
      input: z.null(),
      output: z.string(),
      handler: () => "rebuilt",
    });
    const backend = defineAppBackend({ methods: { rebuildCopies: method } });
    expect(buildAppApi(backend).methods.rebuildCopies).toHaveProperty(
      "hidden",
      true,
    );
    await expect(
      backend.call("rebuildCopies", null, undefined, memberCaller),
    ).resolves.toBe("rebuilt");
    await expect(
      backend.call("rebuildCopies", 1, undefined, memberCaller),
    ).rejects.toThrow();
  });

  test("a method without the opt-in keeps its completed output contract", async () => {
    type Definition = Parameters<
      typeof defineAppMethod<z.ZodNull, z.ZodString>
    >[0];
    type Ordinary = Extract<Definition, { pending?: undefined }>;
    expectTypeOf<ReturnType<Ordinary["handler"]>>().toEqualTypeOf<
      string | Promise<string>
    >();
    const method = defineAppMethod({
      description: "Read status",
      effect: "read",
      requires: [],
      input: z.null(),
      output: z.string(),
      handler: () => "finished",
    });
    await expect(method.call(null, undefined, memberCaller)).resolves.toBe(
      "finished",
    );
    expect(method.policy.pending).toBeUndefined();
    expect(method.output.safeParse(pending(5000)).success).toBe(false);
  });
  test("an opted-in method can poll and then complete using its declared output", async () => {
    const handler = (_input: null, context: { running: boolean }) =>
      context.running ? pending(5000) : { exitCode: 0 };
    expectTypeOf<ReturnType<typeof handler>>().toEqualTypeOf<
      Pending | { exitCode: number }
    >();
    const method = defineAppMethod({
      description: "Wait for a process",
      effect: "write",
      requires: [],
      pending: true,
      input: z.null(),
      output: z.strictObject({ exitCode: z.number().int() }),
      handler,
    });
    await expect(
      method.call(null, { running: true }, memberCaller),
    ).resolves.toEqual({
      kind: "pending",
      retryAfterMs: 5000,
    });
    await expect(
      method.call(null, { running: false }, memberCaller),
    ).resolves.toEqual({ exitCode: 0 });
    expect(method.policy.pending).toBe(true);
    expect(
      method.output.safeParse({ kind: "pending", retryAfterMs: 999 }).success,
    ).toBe(false);
  });
  test("method policy and copied capability requirements cannot be changed by declaration code", () => {
    const requires: ("computer.writeFile" | "computer.readFile")[] = [
      "computer.writeFile",
    ];
    const method = defineAppMethod({
      description: "Write own file",
      effect: "write",
      requires,
      input: z.object({}),
      output: z.null(),
      handler: () => null,
    });
    expect(Reflect.set(requires, "0", "computer.readFile")).toBe(true);
    expect(method.policy.requires).toEqual(["computer.writeFile"]);
    expect(Reflect.set(method.policy, "effect", "read")).toBe(false);
    expect(Reflect.set(method.policy.requires, "0", "computer.readFile")).toBe(
      false,
    );
    expect(method.policy.effect).toBe("write");
    expect(method.policy.requires).toEqual(["computer.writeFile"]);
  });
  test("a generated method returns an App refusal as a typed reply and keeps faults thrown", async () => {
    const backend = defineAppBackend({
      app: "removals",
      methods: {
        remove: defineAppMethod({
          input: z.object({ name: z.string() }),
          output: z.object({ deleted: z.literal(true) }),
          description: "Remove",
          effect: "write",
          requires: [],
          handler: ({ name }) => {
            if (name === "forked")
              throw new AppMethodRefusal("conflict", "Delete its forks first");
            if (name === "verbose")
              throw new AppMethodRefusal("invalid", "word ".repeat(150));
            if (name === "silent")
              throw new AppMethodRefusal("unavailable", "  ");
            if (name === "ours")
              throw new AppMethodFault(
                "unavailable",
                "the file list couldn't be read",
                "Invalid file frontier",
              );
            if (name === "broken") throw new Error("storage fault");
            return { deleted: true as const };
          },
        }),
      },
    });
    class Removal {
      declare remove: (
        input: { name: string },
        caller: AppMethodCallContext,
      ) => Promise<AppMethodReply>;
    }
    const instance = new (backend.implement(Removal))();
    await expect(
      instance.remove({ name: "forked" }, memberCaller),
    ).resolves.toEqual({
      kind: "refused",
      code: "conflict",
      message: "Delete its forks first",
    });
    await expect(
      instance.remove({ name: "pond" }, memberCaller),
    ).resolves.toEqual({ kind: "ok", value: { deleted: true } });
    await expect(
      instance.remove({ name: "broken" }, memberCaller),
    ).rejects.toThrow("storage fault");
    // Over-long or empty words are still a refusal, never "the App failed".
    await expect(
      instance.remove({ name: "verbose" }, memberCaller),
    ).resolves.toMatchObject({
      kind: "refused",
      message: `${"word ".repeat(99)}word\u2026`,
    });
    const logged = vi.spyOn(console, "error").mockReturnValue();
    await expect(
      instance.remove({ name: "silent" }, memberCaller),
    ).resolves.toMatchObject({ message: unstatedRefusal });
    await expect(
      instance.remove({ name: "ours" }, memberCaller),
    ).resolves.toMatchObject({
      message:
        "Something went wrong on our side, so the file list couldn't be read. Try again.",
    });
    const scope = { teamId: memberCaller.scope.teamId };
    expect(
      logged.mock.calls.map(([line]) =>
        z.record(z.string(), z.string()).parse(JSON.parse(String(line))),
      ),
    ).toEqual([
      {
        event: "app_method_fault",
        level: "error",
        app: "removals",
        method: "remove",
        ...scope,
        detail: "refused without a reason",
      },
      {
        event: "app_method_fault",
        level: "error",
        app: "removals",
        method: "remove",
        ...scope,
        detail: "Invalid file frontier",
      },
    ]);
    logged.mockRestore();
    // Direct dispatch keeps the App's own refusal for its own routes.
    await expect(
      backend.call("remove", { name: "forked" }, undefined, memberCaller),
    ).rejects.toBeInstanceOf(AppMethodRefusal);
  });
  test("facet class registration generates declared methods and refuses bypasses", async () => {
    const handler = vi.fn(
      ({ text }: { text: string }, context: { prefix: string }) =>
        `${context.prefix}${text}`,
    );
    const backend = defineAppBackend({
      methods: {
        echo: defineAppMethod({
          input: z.object({ text: z.string() }),
          output: z.string(),
          description: "Echo",
          effect: "read",
          requires: [],
          handler,
        }),
      },
    });
    class Echo {
      constructor(readonly prefix: string) {}
      declare echo: (
        input: { text: string | number },
        caller: import("@fungi.computer/puffball/app").AppMethodCallContext,
      ) => Promise<AppMethodReply>;
    }
    const Checked = backend.implement(Echo);
    expectTypeOf(Checked).toEqualTypeOf<typeof Echo>();
    const instance = new Checked("own:");
    expect(Object.hasOwn(Checked.prototype, "gill")).toBe(false);
    await expect(
      instance.echo({ text: "hello" }, memberCaller),
    ).resolves.toEqual({ kind: "ok", value: "own:hello" });
    expect(handler).toHaveBeenCalledOnce();
    await expect(
      instance.echo({ text: 1 }, memberCaller),
    ).resolves.toMatchObject({ kind: "refused", code: "invalid" });
    expect(handler).toHaveBeenCalledOnce();
    class Missing {
      constructor(readonly prefix: string) {}
    }
    expect(backend.implement(Missing)).toBe(Missing);
    class Handwritten {
      echo() {
        return "bypass";
      }
    }
    expect(() => backend.implement(Handwritten)).toThrow(/generated/);
    class Extra extends Missing {
      secret() {
        return "hidden";
      }
    }
    expect(() => backend.implement(Extra)).toThrow(/Undeclared/);
    class InheritedExtra extends Extra {}
    expect(() => backend.implement(InheritedExtra)).toThrow(/Undeclared/);
    class Getter {
      constructor(readonly value: string) {}
      get secret() {
        return this.value;
      }
    }
    expect(() => backend.implement(Getter)).toThrow(/accessor/);
    class PromiseLike {
      fetch() {
        return new Response();
      }
    }
    Object.defineProperty(
      PromiseLike.prototype,
      appApiReservedMethodNames.rpc[0],
      {
        value: () => "hidden",
      },
    );
    expect(() => backend.implement(PromiseLike)).toThrow(/Undeclared/);
    class Duplicate {
      dup() {
        return "hidden";
      }
    }
    expect(() => backend.implement(Duplicate)).toThrow(/Undeclared/);
    class Lifecycle {
      fetch() {
        return new Response();
      }
      alarm() {
        return Promise.resolve();
      }
      webSocketMessage() {
        return Promise.resolve();
      }
      webSocketClose() {
        return Promise.resolve();
      }
      webSocketError() {
        return Promise.resolve();
      }
    }
    expect(backend.implement(Lifecycle)).toBe(Lifecycle);
  });
  test("handlers receive the calling instance's context, never module-level Team state", async () => {
    const backend = defineAppBackend({
      methods: {
        count: defineAppMethod({
          input: z.object({}),
          output: z.number(),
          description: "Read count",
          effect: "read",
          requires: [],
          handler: (_input, context: { count: number }) => context.count,
        }),
      },
    });
    await expect(
      backend.call("count", {}, { count: 1 }, memberCaller),
    ).resolves.toBe(1);
    await expect(
      backend.call("count", {}, { count: 2 }, memberCaller),
    ).resolves.toBe(2);
  });
  test("the build emits declared event payload schemas alongside methods", () => {
    const backend = defineAppBackend({
      methods: {},
      events: {
        "git.push": {
          description: "A repository accepted a push",
          payload: z.strictObject({
            type: z.literal("git.push"),
            timestamp: z.string(),
            data: z.strictObject({ branch: z.string() }),
          }),
        },
      },
    });
    const api = buildAppApi(backend);
    expect(api).toEqual({
      methods: {},
      events: {
        "git.push": {
          description: "A repository accepted a push",
          payload: {
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            properties: {
              type: { type: "string", const: "git.push" },
              timestamp: { type: "string" },
              data: {
                type: "object",
                properties: { branch: { type: "string" } },
                required: ["branch"],
                additionalProperties: false,
              },
            },
            required: ["type", "timestamp", "data"],
            additionalProperties: false,
          },
        },
      },
    });
    expect(
      buildAppDeclaration(backend, {
        capabilities: [],
        handlers: [],
        roles: [],
      }).api,
    ).toEqual(api);
    expect(buildAppApi(defineAppBackend({ methods: {} }))).toEqual({
      methods: {},
    });
  });

  test("the build emits schemas from the serving method exports without executing handlers", () => {
    const handler = vi.fn(({ prompt }: { prompt: string }) => ({ prompt }));
    const compile = (input: z.ZodType<{ prompt: string }>) => {
      const backend = defineAppBackend({
        methods: {
          generate: defineAppMethod({
            input,
            output: z.object({ prompt: z.string() }),
            description: "Generate an image",
            effect: "write",
            requires: ["media.generation"],
            handler,
          }),
        },
      });
      const declaration = buildAppDeclaration(backend, {
        capabilities: ["media.generation"],
        handlers: [],
        roles: ["media"],
      });
      return Schema.encodeUnknownSync(appBuildJsonSchema)(
        createAppBuild(
          null,
          {
            artifactRef: parseArtifactRef("artifact:backend"),
            digest: parseSha256Digest(`sha256:${"a".repeat(64)}`),
            version: "1",
            byteLength: 1,
            mediaType: "application/vnd.fungi.app-backend+json",
          },
          declaration,
        ),
      );
    };
    const first = compile(z.object({ prompt: z.string() }));
    const changed = compile(z.object({ prompt: z.string().max(200) }));
    expect(handler).not.toHaveBeenCalled();
    expect(
      Schema.decodeUnknownSync(appBuildJsonSchema)(changed).declaration?.api
        ?.methods.generate.input,
    ).toMatchObject({
      type: "object",
      properties: { prompt: { type: "string", maxLength: 200 } },
      required: ["prompt"],
    });
    const digest = (bytes: string) =>
      createHash("sha256").update(bytes).digest("hex");
    expect(digest(first)).not.toBe(digest(changed));
  });

  test("typed handlers and the admitted method table share JSON input/output parsing", async () => {
    const backend = defineAppBackend({
      methods: {
        echo: defineAppMethod({
          input: z.object({ text: z.string() }),
          output: z.object({ text: z.string() }),
          description: "Echo text",
          effect: "read",
          requires: [],
          handler: (input) => {
            expectTypeOf(input).toEqualTypeOf<{ text: string }>();
            return { text: input.text };
          },
        }),
      },
    });
    await expect(
      backend.call("echo", { text: "hello" }, undefined, memberCaller),
    ).resolves.toEqual({
      text: "hello",
    });
    await expect(
      backend.call("echo", { text: 1 }, undefined, memberCaller),
    ).rejects.toThrow();
    for (const name of ["secret", "constructor", "toString", "fetch"]) {
      await expect(
        backend.call(name, {}, undefined, memberCaller),
      ).rejects.toThrow(/Undeclared/);
    }
  });

  test("rejects invalid input before a handler can run", async () => {
    const handler = vi.fn(() => "valid");
    const backend = defineAppBackend({
      methods: {
        echo: defineAppMethod({
          input: z.object({ text: z.string() }),
          output: z.string(),
          description: "Echo text",
          effect: "read",
          requires: [],
          handler,
        }),
      },
    });
    await expect(
      backend.call("echo", { text: 1 }, undefined, memberCaller),
    ).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
    await expect(
      backend.call("echo", { text: "ready" }, undefined, memberCaller),
    ).resolves.toBe("valid");
    expect(handler).toHaveBeenCalledOnce();
  });

  test("checks outputs even when a handler obtains malformed data from storage", async () => {
    const backend = defineAppBackend({
      methods: {
        count: defineAppMethod({
          input: z.object({}),
          output: z.number().int().nonnegative(),
          description: "Count records",
          effect: "read",
          requires: [],
          handler: () => -1,
        }),
      },
    });
    await expect(
      backend.call("count", {}, undefined, memberCaller),
    ).rejects.toThrow();
  });

  test("build admission rejects undeclared capabilities and oversized exported schemas", () => {
    const method = (input: z.ZodType) =>
      defineAppMethod({
        input,
        output: z.string(),
        description: "Read",
        effect: "read",
        requires: ["computer.readFile"],
        handler: () => "value",
      });
    const backend = defineAppBackend({
      methods: { read: method(z.object({})) },
    });
    expect(() =>
      buildAppDeclaration(backend, {
        capabilities: [],
        handlers: [],
        roles: [],
      }),
    ).toThrow(/outside/);
    expect(() =>
      buildAppApi(
        defineAppBackend({
          methods: { read: method(z.object({}).describe("x".repeat(20_001))) },
        }),
      ),
    ).toThrow(/bound/);
  });

  test("external effects remain descriptive, not an App-declared approval promise", () => {
    const base = {
      input: z.object({}),
      output: z.boolean(),
      description: "Install",
      effect: "external",
      requires: [],
      handler: () => true,
    } as const;
    const backend = defineAppBackend({
      methods: {
        install: defineAppMethod(base),
      },
    });
    expect(buildAppApi(backend).methods.install.effect).toBe("external");
    expect(buildAppApi(backend).methods.install).not.toHaveProperty("approval");
  });
});

test("delivers the Hub caller separately from backend state and method input", async () => {
  const backend = defineAppBackend({
    methods: {
      caller: defineAppMethod({
        input: z.strictObject({ actor: z.string() }),
        output: z.strictObject({
          actor: z.string(),
          agentId: z.string(),
          marker: z.string(),
        }),
        description: "Observe trusted caller",
        effect: "read",
        requires: [],
        handler: (
          _input,
          state: { marker: string },
          caller: import("@fungi.computer/puffball/app").AppMethodCallContext,
        ) => ({
          actor: caller.actor.kind,
          agentId:
            caller.actor.kind === "agent" ? caller.actor.agentId : "missing",
          marker: state.marker,
        }),
      }),
    },
  });
  await expect(
    backend.call(
      "caller",
      { actor: "spoofed" },
      { marker: "backend" },
      {
        scope: { kind: "team" as const, teamId: "team_fixture" },
        computerId: null,
        actor: { kind: "agent", agentId: "agent-a" },
      },
    ),
  ).resolves.toEqual({ actor: "agent", agentId: "agent-a", marker: "backend" });
});

test("runtime calls refuse invalid caller identities before a handler runs", async () => {
  const handler = vi.fn(() => null);
  const backend = defineAppBackend({
    methods: {
      read: defineAppMethod({
        description: "Read",
        effect: "read",
        requires: [],
        input: z.object({}),
        output: z.null(),
        handler,
      }),
    },
  });
  const callers: AppMethodCallContext[] = [
    {
      scope: { kind: "team" as const, teamId: "team_fixture" },
      computerId: null,
      actor: { kind: "member", memberId: "" },
    },
    {
      scope: { kind: "team" as const, teamId: "team_fixture" },
      computerId: null,
      actor: { kind: "member", memberId: "x".repeat(257) },
    },
    {
      scope: { kind: "team" as const, teamId: "team_fixture" },
      computerId: null,
      actor: { kind: "team-key", keyId: "x".repeat(257) },
    },
    {
      scope: { kind: "team" as const, teamId: "team_fixture" },
      computerId: "x".repeat(257),
      actor: { kind: "member", memberId: "member-a" },
    },
  ];
  for (const caller of callers)
    await expect(backend.call("read", {}, undefined, caller)).rejects.toThrow();
  expect(handler).not.toHaveBeenCalled();
});
test.each(["then", "ctx", "fetch", "constructor"])(
  "runtime backend registration refuses reserved method %s before declaration generation",
  (name) => {
    const method = defineAppMethod({
      description: "Read",
      effect: "read",
      requires: [],
      input: z.object({}),
      output: z.null(),
      handler: () => null,
    });
    expect(() => defineAppBackend({ methods: { [name]: method } })).toThrow(
      /method name/,
    );
  },
);

test("surface Gills build without a read method and cannot execute as rows", async () => {
  expect(gillDefinitions).toHaveProperty("defineAppSurfaceGill");
  const surface = gillDefinitions.defineAppSurfaceGill({
    id: "canvas",
    title: "Canvas",
    sizes: ["M", "L"],
  });
  const backend = defineAppBackend({ methods: {}, gills: [surface] });
  expect(
    buildAppDeclaration(backend, {
      capabilities: [],
      handlers: [],
      roles: [],
    }).gills,
  ).toEqual([
    {
      id: "canvas",
      title: "Canvas",
      view: "surface",
      desktop: { sizes: ["M", "L"] },
    },
  ]);
  await expect(
    backend.gill({ id: "canvas" }, undefined, memberCaller),
  ).rejects.toThrow(/row|read/i);
});

test("a Gill generates its source declaration and calls the same parsed method", async () => {
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "Read entries",
        effect: "read",
        requires: [],
        input: z.strictObject({
          prefix: z.string().min(1),
          limit: z.number().int().min(1).max(200),
        }),
        output: z.strictObject({ label: z.string().trim() }),
        handler: (input, context: { suffix: string }) => ({
          label: ` ${input.prefix}${context.suffix} `,
        }),
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        limit: 20,
        id: "entries",
        title: "Entries",
        sizes: ["M"],
        source: "list",
        params: [
          {
            key: "repository",
            label: "Repository",
            kind: "repository",
            required: true,
          },
        ],
        watch: { storage: "entries-changed" },
        input: ({ params, limit }) => ({
          prefix: params.repository ?? "",
          limit,
        }),
        rows: (output) => ({
          viewId: "entries",
          title: "Entries",
          state: "full",
          rows: [
            {
              id: "entry",
              title: z.strictObject({ label: z.string() }).parse(output).label,
            },
          ],
        }),
      }),
    ],
  });
  expect(
    buildAppDeclaration(backend, { capabilities: [], handlers: [], roles: [] })
      .gills,
  ).toEqual([
    {
      view: "rows",
      id: "entries",
      title: "Entries",
      source: "list",
      desktop: { sizes: ["M"] },
      params: [
        {
          key: "repository",
          label: "Repository",
          kind: "repository",
          required: true,
        },
      ],
      watch: { storage: "entries-changed" },
    },
  ]);
  await expect(
    backend.gill(
      { id: "entries", params: { repository: "notes" } },
      { suffix: "!" },
      memberCaller,
    ),
  ).resolves.toMatchObject({ rows: [{ title: "notes!" }] });
  await expect(
    backend.gill(
      { id: "entries", params: { repository: "x".repeat(257) } },
      { suffix: "!" },
      memberCaller,
    ),
  ).rejects.toThrow();
  await expect(
    backend.gill({ id: "missing" }, { suffix: "!" }, memberCaller),
  ).rejects.toThrow(/Undeclared/);
});

test("Gill builds refuse write and missing sources and a second manifest catalog", () => {
  const view = defineAppGill({
    view: "rows",
    limit: 20,
    id: "status",
    title: "Status",
    source: "status",
    input: ({ limit }) => ({ limit }),
    rows: () => ({
      viewId: "status",
      title: "Status",
      state: "empty",
      rows: [],
    }),
  });
  const declaration = { capabilities: [], handlers: [], roles: [] };
  const write = defineAppMethod({
    description: "Write",
    effect: "write",
    requires: [],
    input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
    output: z.null(),
    handler: () => null,
  });
  expect(() =>
    buildAppDeclaration(
      defineAppBackend({ methods: { status: write }, gills: [view] }),
      declaration,
    ),
  ).toThrow(/read method/);
  expect(() =>
    buildAppDeclaration(
      defineAppBackend({ methods: {}, gills: [view] }),
      declaration,
    ),
  ).toThrow(/read method/);
  expect(() =>
    buildAppDeclaration(defineAppBackend({ methods: {} }), {
      ...declaration,
      gills: [view.declaration],
    }),
  ).toThrow(/second catalog/);
});

test("a Gill reports missing declared context and refuses unknown placement keys before its source", async () => {
  const handler = vi.fn(() => null);
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "List",
        effect: "read",
        requires: [],
        input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
        output: z.null(),
        handler,
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        limit: 20,
        id: "entries",
        title: "Entries",
        source: "list",
        params: [
          {
            key: "repository",
            label: "Repository",
            kind: "repository",
            required: true,
          },
        ],
        input: ({ limit }) => ({ limit }),
        rows: () => ({
          viewId: "entries",
          title: "Entries",
          state: "empty",
          rows: [],
        }),
      }),
    ],
  });
  await expect(
    backend.gill({ id: "entries" }, undefined, memberCaller),
  ).resolves.toMatchObject({
    reason: "params_required",
    error: "Choose repository",
  });
  await expect(
    backend.gill(
      { id: "entries", params: { arbitrary: "value" } },
      undefined,
      memberCaller,
    ),
  ).rejects.toThrow(/Undeclared Gill parameter/);
  expect(handler).not.toHaveBeenCalled();
});

test("a generated facet Gill preserves caller context and rejects malformed source output", async () => {
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "List",
        effect: "read",
        requires: [],
        input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
        output: z.number().nonnegative(),
        handler: (_input, context: { count: number }, caller) => {
          expect(caller.actor).toEqual(memberCaller.actor);
          return context.count;
        },
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        limit: 20,
        id: "count",
        title: "Count",
        source: "list",
        input: ({ limit }) => ({ limit }),
        rows: (output) => ({
          viewId: "count",
          title: "Count",
          state: "full",
          rows: [{ id: "count", title: String(z.number().parse(output)) }],
        }),
      }),
    ],
  });
  class Facet {
    constructor(readonly count: number) {}
    declare gill: (
      input: { id: string },
      caller: AppMethodCallContext,
    ) => Promise<GillResponse>;
  }
  const Checked = backend.implement(Facet);
  await expect(
    new Checked(2).gill({ id: "count" }, memberCaller),
  ).resolves.toMatchObject({ rows: [{ title: "2" }] });
  await expect(
    new Checked(-1).gill({ id: "count" }, memberCaller),
  ).rejects.toThrow();
  expect(() =>
    defineAppBackend({
      methods: {
        gill: defineAppMethod({
          description: "Override",
          effect: "read",
          requires: [],
          input: z.null(),
          output: z.null(),
          handler: () => null,
        }),
      },
    }),
  ).toThrow(/method name/);
});

test("Gill page size reaches the source and long text never removes a row or changes its next cursor", async () => {
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "List a page",
        effect: "read",
        requires: [],
        input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
        output: z.strictObject({
          labels: z.array(z.string()),
          next: z.string(),
        }),
        handler: ({ limit }) => ({
          labels: Array.from(
            { length: limit },
            (_, i) => `${String(i)}:${"🌱".repeat(5000)}`,
          ),
          next: "source-next",
        }),
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        id: "page",
        title: "Page",
        source: "list",
        limit: 200,
        input: ({ limit }) => ({ limit }),
        rows: (output) => {
          const page = z
            .strictObject({ labels: z.array(z.string()), next: z.string() })
            .parse(output);
          return {
            viewId: "page",
            title: "Page",
            state: "full",
            rows: page.labels.map((label, i) => ({
              id: String(i),
              title: label,
              open: { params: [{ key: "item", value: String(i) }] },
            })),
            next: page.next,
          };
        },
      }),
    ],
  });
  const page = await backend.gill({ id: "page" }, undefined, memberCaller);
  if (!("state" in page) || page.state !== "full")
    throw new Error("Expected a full source page");
  expect(page.rows).toHaveLength(200);
  expect(page.rows[0]?.id).toBe("0");
  expect(page.rows[199]?.id).toBe("199");
  expect(page.rows[199]?.open).toEqual({
    params: [{ key: "item", value: "199" }],
  });
  expect(page.next).toBe("source-next");
  expect(
    new TextEncoder().encode(JSON.stringify(page)).byteLength,
  ).toBeLessThanOrEqual(240 * 1024);
  expect(page.rows[0]?.title).toContain("…");
});

test("a Gill refuses an oversized source page or navigation without silently dropping records", async () => {
  const method = defineAppMethod({
    description: "List",
    effect: "read",
    requires: [],
    input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
    output: z.null(),
    handler: () => null,
  });
  const create = (limit: number, count: number) =>
    defineAppBackend({
      methods: { list: method },
      gills: [
        defineAppGill({
          view: "rows",
          id: "records",
          title: "Records",
          source: "list",
          limit,
          input: ({ limit }) => ({ limit }),
          rows: () => ({
            viewId: "records",
            title: "Records",
            state: "full",
            rows: Array.from({ length: count }, (_, i) => ({
              id: String(i),
              title: "Record",
              open: {
                params: Array.from({ length: 16 }, (_, j) => ({
                  key: String(j),
                  value: "x".repeat(1024),
                })),
              },
            })),
            next: "source-next",
          }),
        }),
      ],
    });
  await expect(
    create(1, 2).gill({ id: "records" }, undefined, memberCaller),
  ).rejects.toThrow(/page size/);
  await expect(
    create(200, 200).gill({ id: "records" }, undefined, memberCaller),
  ).rejects.toThrow(/navigation.*byte budget/);
});

test("a required placement key must be supplied even when its name exists on Object.prototype", async () => {
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "List",
        effect: "read",
        requires: [],
        input: z.strictObject({ limit: z.number().int().min(1).max(200) }),
        output: z.null(),
        handler: () => null,
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        id: "entries",
        title: "Entries",
        source: "list",
        limit: 1,
        params: [
          {
            key: "constructor",
            label: "Repository",
            kind: "repository",
            required: true,
          },
        ],
        input: ({ limit }) => ({ limit }),
        rows: () => ({
          viewId: "entries",
          title: "Entries",
          state: "empty",
          rows: [],
        }),
      }),
    ],
  });
  await expect(
    backend.gill({ id: "entries", params: {} }, undefined, memberCaller),
  ).resolves.toMatchObject({ reason: "params_required" });
  await expect(
    backend.gill(
      { id: "entries", params: { constructor: "notes" } },
      undefined,
      memberCaller,
    ),
  ).resolves.toMatchObject({ state: "empty" });
});

test("a picker reads its declared options method with partial placement context and its own policy", async () => {
  const backend = defineAppBackend({
    methods: {
      list: defineAppMethod({
        description: "List rows",
        effect: "read",
        requires: [],
        input: z.strictObject({ limit: z.number() }),
        output: z.null(),
        handler: (_input, context: { title: string }) => {
          expect(context).toEqual({ title: " Main " });
          throw new Error("Rows source must not run for a picker");
        },
      }),
      "branches.options": defineAppMethod({
        description: "Choose branches",
        effect: "read",
        requires: ["git.repository"],
        input: z.strictObject({
          limit: z.number().int(),
          after: z.string().optional(),
          params: z.strictObject({ repository: z.string() }),
        }),
        output: z.strictObject({
          options: z.array(
            z.strictObject({ value: z.string(), label: z.string().trim() }),
          ),
          next: z.string(),
        }),
        handler: (input, context: { title: string }, caller) => {
          expect(input).toEqual({
            limit: 20,
            after: "before",
            params: { repository: "notes" },
          });
          expect(caller).toEqual(memberCaller);
          return {
            options: [{ value: "main", label: context.title }],
            next: "after",
          };
        },
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        id: "entries",
        title: "Entries",
        source: "list",
        limit: 20,
        params: [
          {
            key: "repository",
            label: "Repository",
            kind: "repository",
            required: true,
          },
          {
            key: "branch",
            label: "Branch",
            kind: "branch",
            required: true,
            options: "branches.options",
          },
        ],
        input: ({ limit }) => ({ limit }),
        rows: () => ({
          viewId: "entries",
          title: "Entries",
          state: "empty",
          rows: [],
        }),
      }),
    ],
  });
  const declared = buildAppDeclaration(backend, {
    capabilities: ["git.repository"],
    handlers: [],
    roles: [],
  }).gills?.[0];
  expect(declared?.view === "rows" && declared.params?.[1]?.options).toBe(
    "branches.options",
  );
  await expect(
    backend.gill(
      {
        id: "entries",
        options: "branch",
        params: { repository: "notes" },
        after: "before",
      },
      { title: " Main " },
      memberCaller,
    ),
  ).resolves.toEqual({
    options: [{ value: "main", label: "Main" }],
    next: "after",
  });
});

test("a picker cannot declare a write or undeclared options source", () => {
  const method = (effect: "read" | "write") =>
    defineAppMethod({
      description: "Read",
      effect,
      requires: [],
      input: z.strictObject({ limit: z.number() }),
      output: z.null(),
      handler: () => null,
    });
  const view = defineAppGill({
    view: "rows",
    id: "entries",
    title: "Entries",
    source: "list",
    limit: 20,
    params: [
      {
        key: "repository",
        label: "Repository",
        kind: "repository",
        required: true,
        options: "repos.options",
      },
    ],
    input: ({ limit }) => ({ limit }),
    rows: () => ({
      viewId: "entries",
      title: "Entries",
      state: "empty",
      rows: [],
    }),
  });
  const candidates: Readonly<Record<string, AppBackendMethod>>[] = [
    { list: method("read") },
    { list: method("read"), "repos.options": method("write") },
  ];
  for (const methods of candidates)
    expect(() =>
      buildAppDeclaration(defineAppBackend({ methods, gills: [view] }), {
        capabilities: [],
        handlers: [],
        roles: [],
      }),
    ).toThrow(/options.*read method/);
});

test("background continuation is generated from one backend definition", () => {
  const write = defineAppMethod({
    description: "Write",
    effect: "write",
    requires: ["computer.writeFile"],
    input: z.object({}),
    output: z.object({ more: z.boolean() }),
    handler: () => ({ more: false }),
  });
  const backend = defineAppBackend({
    methods: { save: write, continueWrites: write },
    sync: { method: "continueWrites" },
  });
  expect(backend.sync).toEqual({ method: "continueWrites" });
  expect(
    buildAppDeclaration(backend, {
      capabilities: ["computer.writeFile"],
      handlers: [],
      roles: [],
      backend: { bindings: [] },
    }).backend?.sync,
  ).toEqual({ method: "continueWrites" });
});

test("a Gill projection retains its placement repository when the read result omits it", async () => {
  const backend = defineAppBackend({
    methods: {
      commits: defineAppMethod({
        description: "Read the saved commit",
        effect: "read",
        requires: [],
        input: z.strictObject({ repo: z.string(), limit: z.literal(1) }),
        output: z.string(),
        handler: () => "a".repeat(40),
      }),
    },
    gills: [
      defineAppGill({
        view: "rows",
        id: "commits",
        title: "Commits",
        source: "commits",
        limit: 1,
        params: [
          {
            key: "repo",
            label: "Repository",
            kind: "repository",
            required: true,
          },
        ],
        input: ({ params, limit }) => ({
          repo: z.string().parse(params.repo),
          limit,
        }),
        rows: (output, { params }) => ({
          viewId: "commits",
          title: "Commits",
          state: "full",
          rows: [
            {
              id: z.string().parse(output),
              title: "Saved commit",
              open: {
                params: [
                  { key: "repo", value: z.string().parse(params.repo) },
                  { key: "hash", value: z.string().parse(output) },
                ],
              },
            },
          ],
        }),
      }),
    ],
  });
  for (const repo of ["pond", "garden"]) {
    const page = await backend.gill(
      { id: "commits", params: { repo } },
      undefined,
      memberCaller,
    );
    if ("options" in page) throw new Error("Expected commit rows");
    expect(page.rows[0]?.open?.params).toEqual([
      { key: "repo", value: repo },
      { key: "hash", value: "a".repeat(40) },
    ]);
  }
});

describe("App Region events", () => {
  class RegionFacet {
    count = 0;
  }
  /** Reach the installed entry the way the supervisor's facade does: by name. */
  const installedRegionSchema = z.object({
    onRegion: z.custom<
      (raw: z.output<ReturnType<typeof z.json>>) => Promise<object>
    >((value) => value instanceof Function),
  });
  const deliver = (facet: RegionFacet, json: string) =>
    installedRegionSchema
      .parse(facet)
      .onRegion.call(facet, z.json().parse(JSON.parse(json)));
  const region = defineAppBackend<RegionFacet>({
    methods: {},
    region: (event, facet) => {
      facet.count++;
      return Promise.resolve(
        event.kind === "connect"
          ? {
              send: [
                { connection: event.connection, data: event.caller.scope.kind },
              ],
            }
          : { wakeAt: 1_000 },
      );
    },
  });
  const Facet = region.implement(class extends RegionFacet {});

  test("installs one region entry that validates both sides", async () => {
    const facet = new Facet();
    await expect(
      deliver(
        facet,
        JSON.stringify({
          kind: "connect",
          connection: "c1",
          caller: memberCaller,
        }),
      ),
    ).resolves.toEqual({ send: [{ connection: "c1", data: "team" }] });
    await expect(deliver(facet, '{"kind":"alarm"}')).resolves.toEqual({
      wakeAt: 1_000,
    });
    expect(facet.count).toBe(2);
    await expect(
      deliver(facet, JSON.stringify({ kind: "alarm", caller: memberCaller })),
    ).rejects.toThrow();
    expect(facet.count).toBe(2);
  });

  test("never exposes a region entry the App did not declare", () => {
    const Plain = defineAppBackend({ methods: {} }).implement(
      class Plain extends RegionFacet {},
    );
    expect("onRegion" in Plain.prototype).toBe(false);
    const spoof = defineAppMethod({
      description: "spoof",
      effect: "read",
      requires: [],
      input: z.object({}),
      output: z.object({}),
      handler: () => ({}),
    });
    expect(() => defineAppBackend({ methods: { onRegion: spoof } })).toThrow(
      "Invalid App backend method name",
    );
  });

  test("refuses a reply asking for more than the supervisor allows", async () => {
    const Greedy = defineAppBackend({
      methods: {},
      region: () => Promise.resolve({ wakeAt: 0 }),
    }).implement(class Greedy extends RegionFacet {});
    await expect(deliver(new Greedy(), '{"kind":"alarm"}')).rejects.toThrow();
  });
});

describe("a call with wrong input", () => {
  const save = vi.fn(() => ({ saved: true }));
  const backend = defineAppBackend({
    methods: {
      save: defineAppMethod({
        description: "Save a file",
        effect: "write",
        requires: [],
        input: z.strictObject({
          repo: z.string(),
          files: z.array(z.strictObject({ path: z.string().min(1) })),
        }),
        output: z.object({ saved: z.boolean() }),
        handler: save,
      }),
      broken: defineAppMethod({
        description: "Answer something else than declared",
        effect: "read",
        requires: [],
        input: z.object({}),
        output: z.object({ count: z.number() }),
        handler: () => z.object({ count: z.number() }).parse({ count: "one" }),
      }),
    },
  });

  test("is refused with the name of each wrong field, before the App runs", async () => {
    const wrong = backend.call(
      "save",
      { files: [{ path: "a" }, { path: "" }], extra: true },
      undefined,
      memberCaller,
    );
    await expect(wrong).rejects.toBeInstanceOf(AppMethodRefusal);
    await expect(wrong).rejects.toHaveProperty("code", "invalid");
    await expect(wrong).rejects.toThrow(
      /^The input is wrong\. repo: .+; files\.1\.path: .+"extra"/u,
    );
    expect(save).not.toHaveBeenCalled();
  });

  test("never repeats the wrong value, and keeps to the refusal's length", async () => {
    await expect(
      backend.call(
        "save",
        { repo: 1234567, files: Array.from({ length: 90 }, () => "secret") },
        undefined,
        memberCaller,
      ),
    ).rejects.toThrow(/^(?!.*(?:1234567|secret)).{500}$/su);
  });

  test("differs from an App's own mistake, which stays a failure", async () => {
    await expect(
      backend.call("broken", {}, undefined, memberCaller),
    ).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe("a write's precheck", () => {
  const read = defineAppMethod({
    description: "Check",
    effect: "read",
    hidden: true,
    requires: [],
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  });
  const write = (precheck: string) =>
    defineAppMethod({
      description: "Write",
      effect: "write",
      precheck,
      requires: [],
      input: z.object({}),
      output: z.object({}),
      handler: () => ({}),
    });

  test("is carried into the generated API", () => {
    const backend = defineAppBackend({
      methods: { check: read, place: write("check") },
    });
    expect(buildAppApi(backend).methods.place.precheck).toBe("check");
  });

  test("must name a hidden read method of the same App", () => {
    expect(() =>
      defineAppBackend({ methods: { place: write("missing") } }),
    ).toThrow(/must be a hidden read method/u);
    expect(() =>
      defineAppBackend({
        methods: { place: write("other"), other: write("other") },
      }),
    ).toThrow(/must be a hidden read method/u);
  });
});

describe("a write's words for its approval card", () => {
  test("makes long and multi-line values one bounded line, keeping both ends", () => {
    const answer = appApproval("Makes\na picture.", [
      { label: "Prompt", value: `start\n${"x".repeat(400)}\u0007end` },
      { label: "Model", value: undefined },
      { label: "A", value: "1" },
      { label: "B", value: "2" },
      { label: "C", value: "3" },
      { label: "D", value: "4" },
    ]);
    expect(appPrecheckResultSchema.parse(answer)).toEqual(answer);
    expect(answer.approval?.summary).toBe("Makes a picture.");
    expect(answer.approval?.facts.map(({ label }) => label)).toEqual([
      "Prompt",
      "A",
      "B",
      "C",
    ]);
    const prompt = answer.approval?.facts[0]?.value ?? "";
    expect(prompt).toHaveLength(160);
    expect(prompt).toMatch(/^start x+…x+ end$/u);
    expect(appApproval(" \u200b ")).toEqual({ ok: true });
  });

  test.each(["", " ", "a\nb", "a\u2028b", "a\u202eb", "a\u200bb", "a\u0000"])(
    "refuses %j as a sentence, label or value",
    (text) => {
      for (const approval of [
        { summary: text, facts: [] },
        { summary: "ok", facts: [{ label: text, value: "ok" }] },
        { summary: "ok", facts: [{ label: "ok", value: text }] },
      ])
        expect(appApprovalSummarySchema.safeParse(approval).success).toBe(
          false,
        );
    },
  );
});

describe("a write's approval label", () => {
  const write = (label: string) =>
    defineAppMethod({
      description:
        "Write UTF-8 text. A long developer description for the Agent.",
      effect: "write",
      label,
      requires: [],
      input: z.object({}),
      output: z.object({}),
      handler: () => ({}),
    });

  test("is carried into the generated API", () => {
    const backend = defineAppBackend({
      methods: { save: write("Save a file on your Computer") },
    });
    expect(buildAppApi(backend).methods.save.label).toBe(
      "Save a file on your Computer",
    );
  });

  test("must be one short plain phrase a person reads in a question", () => {
    for (const label of [
      "",
      "x".repeat(49),
      "Save a file. Then more.",
      "Save\na file",
      "Save a file\u202E",
      "Save a\u200Bfile",
    ])
      expect(() =>
        defineAppBackend({ methods: { save: write(label) } }),
      ).toThrow(/label/u);
  });
});

describe("a first read", () => {
  const method = (
    options: Partial<{
      effect: "read" | "write";
      input: z.ZodType;
    }> = {},
  ) =>
    defineAppMethod({
      description: "Read",
      effect: options.effect ?? "read",
      requires: [],
      input: options.input ?? z.strictObject({}),
      output: z.object({}),
      firstRead: true,
      handler: () => ({}),
    });

  test("is carried into the generated API", () => {
    const backend = defineAppBackend({ methods: { open: method() } });
    expect(buildAppApi(backend).methods.open.firstRead).toBe(true);
  });

  test("a write's promise to run beside others reaches the API, and only a write makes it", () => {
    const create = (effect: "read" | "write" | "external") =>
      defineAppMethod({
        description: "Create",
        effect,
        requires: [],
        input: z.strictObject({}),
        output: z.object({}),
        runsBeside: true,
        handler: () => ({}),
      });
    const api = buildAppApi(
      defineAppBackend({ methods: { create: create("write") } }),
    );
    expect(api.methods.create.runsBeside).toBe(true);
    for (const effect of ["read", "external"] as const)
      expect(() => create(effect)).toThrow(/Only an App write/u);
  });

  test("is one method, a read, with an empty input", () => {
    expect(() =>
      defineAppBackend({ methods: { one: method(), two: method() } }),
    ).toThrow(/one first read/u);
    expect(() => method({ effect: "write" })).toThrow(/must be a read/u);
    expect(() => method({ input: z.strictObject({ id: z.string() }) })).toThrow(
      /takes no input/u,
    );
    expect(() =>
      method({ input: z.strictObject({ id: z.string().optional() }) }),
    ).toThrow(/takes no input/u);
  });
});

test("refuses marks stacked over other lines, and thins them in fitted words", () => {
  const stacked = `Safe${"\u0301".repeat(30)}.`;
  expect(
    appApprovalSummarySchema.safeParse({ summary: stacked, facts: [] }).success,
  ).toBe(false);
  // Vietnamese written decomposed stacks two.
  expect(
    appApprovalSummarySchema.safeParse({
      summary: "Tie\u0302\u0301ng.",
      facts: [],
    }).success,
  ).toBe(true);
  expect(appApproval(stacked).approval?.summary).toBe(
    `Safe${"\u0301".repeat(4)}.`,
  );
});
