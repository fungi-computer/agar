import { describe, expect, it } from "vitest";
import { parseNavigationState } from "./internal/schemas.js";

describe("header commands from the last published App release", () => {
  const command = (id: string, variant: string) => ({
    id,
    label: id,
    variant,
  });

  const report = { contractVersion: 3, canGoBack: false, canGoForward: false };

  it("keeps the buttons and draws a retired face as a calm one", () => {
    const state = parseNavigationState({
      ...report,
      primary: [command("approve", "outline"), command("merge", "primary")],
      menu: [command("delete", "ghost")],
    });
    expect(state.primary).toEqual([
      { id: "approve", label: "approve" },
      { id: "merge", label: "merge", variant: "primary" },
    ]);
    expect(state.menu).toEqual([{ id: "delete", label: "delete" }]);
  });

  it("still refuses a face no release ever sent", () => {
    expect(() =>
      parseNavigationState({
        ...report,
        primary: [command("run", "filled")],
      }),
    ).toThrow();
  });
});
