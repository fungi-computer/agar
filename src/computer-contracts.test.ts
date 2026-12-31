import { expect, it } from "vitest";
import * as computerContracts from "./computer-contracts.js";
import {
  appComputerAdmissionRefusalSchema,
  appComputerDispatchRefusalSchema,
  appComputerExecTimeoutSchema,
  appComputerInputRefusalSchema,
  appComputerPlainRefusalSchema,
  appComputerRefusalCodeSchema,
  appComputerUnavailableSchema,
  connectorOperationBudgetKindSchema,
  connectorOperationBudgetRefusalSchema,
  computerContainerSleepAfterMs,
  computerIdleSleepAfterText,
  computerQueueNotice,
  computerRefusalMessage,
} from "./computer-contracts.js";

it("exports only public Computer outcomes and create contracts, not host credential contracts", () => {
  expect(Object.keys(computerContracts).sort()).toEqual(
    [
      "appComputerAdmissionRefusalSchema",
      "appComputerDispatchRefusalSchema",
      "appComputerExecTimeoutSchema",
      "appComputerInputRefusalSchema",
      "appComputerNamedFileRefusalSchema",
      "appComputerNamedRefusalSchema",
      "appComputerNamedRefusalsDate",
      "appComputerPlainRefusalSchema",
      "appComputerRefusalCodeSchema",
      "appComputerUnavailableSchema",
      "connectorOperationBudgetKindSchema",
      "computerContainerSleepAfterMs",
      "computerCreateInputSchema",
      "computerCreateOutcomeSchema",
      "computerCreditNeedSchema",
      "computerFileReadReasonSchema",
      "computerFileReadRefusalSchema",
      "computerSizeCatalog",
      "computerSizeOfferSchema",
      "computerSizeOrder",
      "computerSizeResourcesText",
      "computerSshHostKeyAlias",
      "computerSshHostKeyAliasSchema",
      "computerSshIdSchema",
      "computerUnsavedFilesSchema",
      "computerUnsavedFilesText",
      "computerUnsavedSentence",
      "computerNotePrefix",
      "computerUnsavedCountSentence",
      "computerReasonWithoutNames",
      "computerIdleSleepAfterText",
      "computerMadeRoomCloseCode",
      "computerMadeRoomNotice",
      "computerMadeRoomSessionLine",
      "computerQueueNotice",
      "computerRestartConfirmationText",
      "computerRefusalMessage",
      "computerSavedCopyHeader",
      "computerUnreachableMessage",
      "connectorOperationBudgetRefusalSchema",
      "startWithoutDatabaseMessage",
      "unsyncedMessage",
    ].sort(),
  );
});

it("retains each existing admission and attachment budget outcome", () => {
  for (const error of [
    "revoked",
    "not_granted",
    "command_list",
    "grantor_lost_authority",
    "unavailable",
  ]) {
    const result = { error };
    expect(appComputerAdmissionRefusalSchema.parse(result)).toEqual(result);
  }
  for (const kind of ["exec", "write", "media"]) {
    const result = {
      error: "attachment_budget_exceeded",
      kind,
      retryAfterMs: 123,
    };
    expect(connectorOperationBudgetKindSchema.parse(kind)).toBe(kind);
    expect(connectorOperationBudgetRefusalSchema.parse(result)).toEqual(result);
    expect(appComputerAdmissionRefusalSchema.parse(result)).toEqual(result);
  }
  expect(
    connectorOperationBudgetRefusalSchema.safeParse({
      error: "attachment_budget_exceeded",
      kind: "exec",
    }).success,
  ).toBe(false);
});

it("closes exactly the current argument, dispatch and timeout branches", () => {
  for (const error of ["too_large", "invalid_path", "invalid"]) {
    expect(appComputerInputRefusalSchema.parse({ error })).toEqual({ error });
  }
  for (const error of [
    "not_granted",
    "command_list",
    "too_large",
    "conflict",
    "capacity",
    "unfunded",
    "admission_unavailable",
    "backend_unavailable",
    "unavailable",
  ]) {
    expect(appComputerDispatchRefusalSchema.parse({ error })).toEqual({
      error,
    });
  }
  const unknown = { error: "unavailable", ref: "request-from-owner" };
  expect(appComputerDispatchRefusalSchema.parse(unknown)).toEqual(unknown);
  expect(appComputerAdmissionRefusalSchema.parse(unknown)).toEqual(unknown);
  expect(appComputerPlainRefusalSchema.parse(unknown)).toEqual(unknown);
  // Only an unknown cause carries a ref; a named cause is its own answer.
  expect(
    appComputerDispatchRefusalSchema.safeParse({ error: "capacity", ref: "x" })
      .success,
  ).toBe(false);
  expect(
    appComputerUnavailableSchema.safeParse({ error: "unavailable", ref: "" })
      .success,
  ).toBe(false);
  expect(
    appComputerUnavailableSchema.safeParse({ error: "unavailable" }).success,
  ).toBe(false);
  const timeout = { error: "timeout", requestId: "request-from-owner" };
  expect(appComputerExecTimeoutSchema.parse(timeout)).toEqual(timeout);
  expect(
    appComputerExecTimeoutSchema.safeParse({ error: "timeout" }).success,
  ).toBe(false);
  expect(
    appComputerInputRefusalSchema.safeParse({ error: "invalid_request" })
      .success,
  ).toBe(false);
});

it("never admits a Loader refusal envelope or silently drops extra fields", () => {
  for (const decoder of [
    appComputerAdmissionRefusalSchema,
    appComputerInputRefusalSchema,
    appComputerDispatchRefusalSchema,
    appComputerExecTimeoutSchema,
    connectorOperationBudgetRefusalSchema,
  ]) {
    expect(
      decoder.safeParse({ kind: "local_refusal", code: "not_granted" }).success,
    ).toBe(false);
    expect(
      decoder.safeParse({ error: "unavailable", kind: "local_refusal" })
        .success,
    ).toBe(false);
    expect(decoder.safeParse({ error: "future_error" }).success).toBe(false);
  }
});

it("words every Computer refusal code as a plain sentence, never the code", () => {
  for (const code of appComputerRefusalCodeSchema.options) {
    const sentence = computerRefusalMessage(code);
    expect(sentence).toMatch(/^[A-Z].*\.$/u);
    expect(sentence).not.toContain(code);
    expect(sentence).not.toContain("ref");
  }
  expect(computerRefusalMessage("unavailable", "req_123")).toBe(
    "Your Computer isn't answering right now (ref req_123).",
  );
  expect(computerRefusalMessage("capacity")).toBe(
    "The Computer's host is full right now. Try again in a minute.",
  );
});

it("accepts every plain code an App passes on, and no budget or timeout shape", () => {
  for (const error of appComputerRefusalCodeSchema.options)
    expect(appComputerPlainRefusalSchema.safeParse({ error }).success).toBe(
      error !== "attachment_budget_exceeded" && error !== "timeout",
    );
});

it("says in one plain line how many starts are ahead of a queued Computer", () => {
  expect(computerQueueNotice(1)).toBe(
    "Waiting for a free server: you're next.",
  );
  expect(computerQueueNotice(3)).toBe(
    "Waiting for a free server: 2 ahead of you.",
  );
});

it("reads the idle window in plain words from the one constant", () => {
  expect(computerContainerSleepAfterMs).toBe(10 * 60 * 1_000);
  expect(computerIdleSleepAfterText()).toBe("10 minutes");
  expect(computerIdleSleepAfterText(60 * 60 * 1_000)).toBe("an hour");
  expect(computerIdleSleepAfterText(2 * 60 * 60 * 1_000)).toBe("2 hours");
  expect(computerIdleSleepAfterText(60 * 1_000)).toBe("a minute");
});

it("takes every file name out of a reason, whatever a name says", () => {
  const { computerUnsavedSentence, computerReasonWithoutNames } =
    computerContracts;
  const files = {
    paths: ["/a. These files were not saved: b", "/secret.db"],
    total: 2,
  };
  for (const [kind, nameless] of [
    ["except", "Your files were saved, except some that could not be."],
    ["lost", "Some files were not saved."],
    [
      "gone",
      "Some files could not be saved when it last stopped and are gone.",
    ],
    [
      "unplaced",
      "Some files are saved, but could not be put on this Computer's disk, which may be full.",
    ],
  ] as const) {
    const reason = `It was stopped for an update. ${computerUnsavedSentence(kind, files)} Programs that were running have ended.`;
    expect(reason).toContain("/secret.db");
    expect(computerReasonWithoutNames(reason)).toBe(
      `It was stopped for an update. ${nameless}`,
    );
  }
  expect(computerReasonWithoutNames("The Computer was killed.")).toBe(
    "The Computer was killed.",
  );
});

it("gives every admitted Computer id an SSH host alias the client takes", () => {
  const { computerSshIdSchema, computerSshHostKeyAliasSchema } =
    computerContracts;
  for (const id of ["computer_0f3k9q2m7x1c5v8b4n6za", "a", "A.b-c_d"]) {
    const alias = computerContracts.computerSshHostKeyAlias(
      computerSshIdSchema.parse(id),
    );
    expect(computerSshHostKeyAliasSchema.parse(alias)).toBe(alias);
  }
  for (const id of ["", "-oProxyCommand=x", "_a", ".a", "a b", "a\n", "a,b"]) {
    expect(computerSshIdSchema.safeParse(id).success).toBe(false);
    expect(
      computerSshHostKeyAliasSchema.safeParse(
        computerContracts.computerSshHostKeyAlias(id),
      ).success,
    ).toBe(false);
  }
});
