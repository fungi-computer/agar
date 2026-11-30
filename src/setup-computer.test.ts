import { expect, it } from "vitest";
import { parseContext } from "./internal/schemas.js";

type WireComputer = Readonly<{ state: string; position?: number }>;

function context(computer?: WireComputer) {
  const setup = {
    models: "ready",
    media: "unknown",
    git: "unknown",
    terminal: "unknown",
  };
  return {
    computerId: null,
    focus: { editing: false, surface: null },
    openRequest: null,
    visibility: "visible",
    setup: computer === undefined ? setup : { ...setup, computer },
  };
}

it("carries a queued first Computer in the setup facts an App reads", () => {
  expect(
    parseContext(context({ state: "queued", position: 3 })).setup?.computer,
  ).toEqual({ state: "queued", position: 3 });
  expect(parseContext(context()).setup?.computer).toBeUndefined();
});

it("refuses a queued Computer without a real place in line, or with another state", () => {
  for (const bad of [
    { state: "queued", position: 0 },
    { state: "queued", position: 1.5 },
    { state: "queued" },
    { state: "running", position: 1 },
  ])
    expect(() => parseContext(context(bad))).toThrow();
});
