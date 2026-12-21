import { expect, it } from "vitest";
import { parseStatusItems } from "./internal/status.js";
import { statusActionAllowed, statusText } from "./status.js";

it("cleans person-supplied text into one bounded status line", () => {
  expect(statusText("  my‮older\nname  ")).toBe("my older name");
  expect(statusText("x".repeat(100))).toHaveLength(80);
  expect(statusText("x".repeat(100)).endsWith("…")).toBe(true);
  expect(statusText("/a/very/long/path", 8)).toBe("/a/very…");
});

it("carries the full searchable directory and rejects stale or disabled picker actions", () => {
  const item = {
    kind: "picker",
    id: "computer",
    text: "Computer",
    plural: "Computers",
    value: null,
    placeholder: "Choose a Computer",
    options: Array.from({ length: 40 }, (_, index) => ({
      id: `computer-${String(index)}`,
      text: `Computer ${String(index)}`,
    })),
  };
  const items = parseStatusItems([item]);
  expect(items[0]).toEqual(item);
  expect(
    statusActionAllowed(items, { itemId: "computer", optionId: "computer-39" }),
  ).toBe(true);
  expect(
    statusActionAllowed(items, { itemId: "computer", optionId: "revoked" }),
  ).toBe(false);
  expect(statusActionAllowed(items, { itemId: "computer" })).toBe(false);
  expect(
    statusActionAllowed(parseStatusItems([{ ...item, disabled: true }]), {
      itemId: "computer",
      optionId: "computer-39",
    }),
  ).toBe(false);
  expect(() =>
    parseStatusItems([
      { ...item, options: [item.options[0], item.options[0]] },
    ]),
  ).toThrow();
});
