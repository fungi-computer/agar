import { expect, test } from "vitest";
import { buildAppDeclaration } from "./backend-declaration.js";
import { defineAppBackend, defineAppMethod } from "./backend-definition.js";
import * as z from "zod";
import {
  appGitPushOutcomeSchema,
  dispatchAppGitPush,
  repositoryRefSchema,
  gitPushQuestionSchema,
  gitWriterSchema,
} from "./git.js";

test("authorizeGitPush never admits a visitor as a Git writer or Workflow grantor", () => {
  const actor = { kind: "visitor" };
  expect(gitWriterSchema.safeParse({ kind: "actor", actor }).success).toBe(
    false,
  );
  expect(
    gitWriterSchema.safeParse({
      kind: "installation",
      installationId: "notes",
      onBehalfOf: actor,
    }).success,
  ).toBe(false);
  expect(
    gitWriterSchema.safeParse({
      kind: "actor",
      actor: { kind: "member", memberId: "owner" },
      workflow: {
        workflowId: "garden",
        runId: "run_one",
        nodeId: "save",
        armedBy: actor,
        branches: ["refs/heads/main"],
      },
    }).success,
  ).toBe(false);
  expect(
    gitPushQuestionSchema.safeParse({
      repository: "garden",
      writer: { kind: "actor", actor },
      updates: [
        {
          ref: "refs/heads/main",
          before: "0".repeat(40),
          after: "a".repeat(40),
        },
      ],
    }).success,
  ).toBe(false);
  expect(
    gitWriterSchema.safeParse({
      kind: "actor",
      actor: { kind: "team-key", keyId: "visitor" },
    }).success,
  ).toBe(true);
});

test("the generated declaration retains git push reception and its requested grant", () => {
  const declaration = buildAppDeclaration(defineAppBackend({ methods: {} }), {
    capabilities: ["git.repository"],
    handlers: [],
    roles: [],
    receives: ["git.push"],
  });
  expect(declaration).toMatchObject({
    capabilities: ["git.repository"],
    receives: ["git.push"],
  });
});

test("Git push reception requires its capability and unique known event names", () => {
  const backend = defineAppBackend({ methods: {} });
  expect(() =>
    buildAppDeclaration(backend, {
      capabilities: [],
      handlers: [],
      roles: [],
      receives: ["git.push"],
    }),
  ).toThrow();
  for (const receives of [["git.push", "git.push"], ["unknown"]]) {
    expect(() =>
      buildAppDeclaration(backend, {
        capabilities: ["git.repository"],
        handlers: [],
        roles: [],
        receives,
      }),
    ).toThrow();
  }
});

test("running beside other calls is declared only for what an App receives", () => {
  const backend = defineAppBackend({ methods: {} });
  const declare = (receives: string[], runsBeside: string[]) =>
    buildAppDeclaration(backend, {
      capabilities: ["git.repository"],
      handlers: [],
      roles: [],
      receives,
      runsBeside,
    });
  expect(declare(["git.push"], ["git.push"])).toMatchObject({
    runsBeside: ["git.push"],
  });
  expect(() => declare([], ["git.push"])).toThrow();
  expect(() => declare(["git.push"], ["git.push", "git.push"])).toThrow();
  expect(() => declare(["git.push"], ["save"])).toThrow();
});

test("a push handler's answer reaches the host, and nothing else counts as one", async () => {
  const fact = {
    repository: "garden",
    writer: { kind: "actor", actor: { kind: "member", memberId: "owner" } },
    updates: [
      { ref: "refs/heads/main", before: "0".repeat(40), after: "a".repeat(40) },
    ],
    eventId: "push_one",
  };
  const again = {
    kind: "again" as const,
    reason: "Another push landed first.",
  };
  await expect(
    dispatchAppGitPush({ onGitPush: () => Promise.resolve(again) }, fact),
  ).resolves.toEqual(again);
  expect(appGitPushOutcomeSchema.parse(undefined)).toBe(undefined);
  expect(appGitPushOutcomeSchema.parse(again)).toEqual(again);
  for (const answer of [null, true, { kind: "again" }, { kind: "later" }])
    expect(appGitPushOutcomeSchema.safeParse(answer).success).toBe(false);
});

test.each(["onGitPush", "authorizeGitPush", "authorizeGitRepository"])(
  "%s is a lifecycle handler, never an ordinary App method",
  (name) => {
    const method = defineAppMethod({
      description: "Push",
      effect: "write",
      requires: [],
      input: z.object({}),
      output: z.null(),
      handler: () => null,
    });
    expect(() => defineAppBackend({ methods: { [name]: method } })).toThrow();
    class GitApp {
      onGitPush() {
        return Promise.resolve();
      }
    }
    expect(defineAppBackend({ methods: {} }).implement(GitApp)).toBe(GitApp);
  },
);

test("repository references keep installation and registered Team sources distinct", () => {
  expect(
    repositoryRefSchema.parse({
      kind: "installation",
      installationId: "installation_a",
      repository: "notes",
    }),
  ).toEqual({
    kind: "installation",
    installationId: "installation_a",
    repository: "notes",
  });
  expect(
    repositoryRefSchema.parse({ kind: "team-source", repository: "notes" }),
  ).toEqual({ kind: "team-source", repository: "notes" });
  for (const value of [
    { kind: "installation", repository: "notes" },
    { kind: "installation", installationId: "", repository: "notes" },
    {
      kind: "team-source",
      installationId: "installation_a",
      repository: "notes",
    },
    { kind: "team-source", repository: "../notes" },
    { kind: "unclassified", repository: "notes" },
  ])
    expect(repositoryRefSchema.safeParse(value).success).toBe(false);
});
