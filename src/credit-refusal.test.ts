import { describe, expect, it } from "vitest";
import {
  describeCreditRefusal,
  creditNoticeFactsSchema,
  creditArrivingMessage,
  creditHeldMessage,
  creditRefillingMessage,
  creditTakenBackMessages,
} from "./failure.js";

describe("one credit refusal, with only known and authorized facts", () => {
  it("states the requested words and the admitted estimate, not a new price", () => {
    expect(
      describeCreditRefusal({
        subject: "video",
        priceMilliunits: 72000,
        facts: { canAddCredit: true, availableUsd: 0.08 },
        beforeProvider: true,
      }),
    ).toMatchObject({
      title: "Your Team is out of credit",
      message:
        "This video costs about $0.72, you have $0.08 left. Nothing was charged for this try.",
      action: "billing",
    });
  });

  it.each(["picture", "video", "voice", "music", "answer"] as const)(
    "uses the same copy owner for a %s",
    (subject) => {
      expect(
        describeCreditRefusal({
          subject,
          priceMilliunits: 125000,
          facts: { canAddCredit: true, availableUsd: 0.5 },
        }).message,
      ).toBe("This " + subject + " costs about $1.25, you have $0.50 left.");
    },
  );

  it("omits an unknown estimate and an inaccessible balance without guessing zero", () => {
    expect(
      describeCreditRefusal({
        facts: { canAddCredit: false, ownerName: "Robin" },
      }),
    ).toMatchObject({
      title: "Your Team is out of credit",
      message: "Your Team does not have enough credit for this.",
      payerMessage: "Ask Robin to add credit.",
    });
    expect(
      describeCreditRefusal({
        priceMilliunits: 72000,
        facts: { canAddCredit: false },
      }),
    ).toMatchObject({
      message: "This try costs about $0.72.",
      payerMessage: "Ask your Team owner to add credit.",
    });
    expect(
      describeCreditRefusal({ facts: { canAddCredit: false } }).action,
    ).toBeUndefined();
  });

  it("does not claim no charge from a missing provider fact", () => {
    expect(describeCreditRefusal({ subject: "video" }).message).not.toContain(
      "Nothing was charged",
    );
  });

  it.each([
    [creditHeldMessage, "Credit on hold", false],
    [creditArrivingMessage, "Credit on its way", false],
    [creditRefillingMessage, "Refill on its way", false],
    [creditTakenBackMessages.on_hold, "Credit on hold", true],
    [creditTakenBackMessages.owed, "Credit owed", true],
  ] as const)("keeps the existing truth: %s", (cause, title, billing) => {
    const description = describeCreditRefusal({
      cause,
      facts: { canAddCredit: true },
    });
    expect(description.title).toBe(title);
    expect(description.message).toBe(cause);
    expect(description.action).toBe(billing ? "billing" : undefined);
  });
});

// Every subject that can display the sentence proves both attested and unknown cases.
it.each(["picture", "video", "voice", "music", "answer"] as const)(
  "charge sentence for %s requires definitive pre-provider refusal",
  (subject) => {
    const sentence = "Nothing was charged for this try.";
    expect(
      describeCreditRefusal({ subject, beforeProvider: true }).message,
    ).toContain(sentence);
    expect(
      describeCreditRefusal({ subject, beforeProvider: false }).message,
    ).not.toContain(sentence);
    expect(describeCreditRefusal({ subject }).message).not.toContain(sentence);
  },
);

it.each([Infinity, -Infinity, NaN, -0.01])(
  "rejects an invalid available balance %s with the maintained decoder",
  (availableUsd) => {
    expect(
      creditNoticeFactsSchema.safeParse({ canAddCredit: true, availableUsd })
        .success,
    ).toBe(false);
  },
);
