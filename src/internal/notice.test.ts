import { describe, expect, it } from "vitest";
import { legacyToastFor, parseLegacyToast, parseNotice } from "./notice.js";

describe("notice wire", () => {
  it("accepts a bounded notice and copies it frozen", () => {
    const notice = parseNotice({
      tone: "error",
      title: "Couldn't save",
      cause: "Disk full",
      reference: "ref_1",
      key: "save",
      actions: [{ id: "retry", label: "Retry" }],
    });
    expect(Object.isFrozen(notice)).toBe(true);
    expect(notice.actions).toEqual([{ id: "retry", label: "Retry" }]);
  });

  it("refuses text past each bound, unknown tones and extra properties", () => {
    const base = { tone: "info", title: "ok" } as const;
    const bad = [
      { ...base, title: "" },
      { ...base, title: "x".repeat(121) },
      { ...base, cause: "x".repeat(201) },
      { ...base, reference: "x".repeat(65) },
      { ...base, key: "x".repeat(65) },
      { ...base, tone: "fatal" },
      { ...base, extra: true },
      { ...base, reach: "everywhere" },
      { ...base, key: "k", actions: [], nope: 1 },
      {
        ...base,
        key: "k",
        actions: Array.from({ length: 4 }, (_, i) => ({
          id: `a${String(i)}`,
          label: "A",
        })),
      },
      { ...base, key: "k", actions: [{ id: "a", label: "x".repeat(25) }] },
      {
        ...base,
        key: "k",
        actions: [
          { id: "a", label: "A" },
          { id: "a", label: "B" },
        ],
      },
    ];
    for (const value of bad)
      expect(() => parseNotice(value)).toThrow(/malformed/u);
  });

  it("drops actions from a notice without a key", () => {
    const notice = parseNotice({
      tone: "info",
      title: "ok",
      actions: [{ id: "a", label: "A" }],
    });
    expect(notice.actions).toBeUndefined();
  });

  it("reads a protocol 2 to 4 toast as a notice, keeping a long message's words", () => {
    expect(parseLegacyToast({ message: "Saved", tone: "success" })).toEqual({
      tone: "success",
      title: "Saved",
      reach: "desktop",
    });
    expect(parseLegacyToast({ message: "Saved" }).tone).toBe("info");
    const long = parseLegacyToast({
      message: `${"a".repeat(130)} ${"b".repeat(300)}`,
    });
    expect(long.title).toHaveLength(120);
    expect(long.title.endsWith("…")).toBe(true);
    expect(long.cause?.length).toBeLessThanOrEqual(200);
    expect(() => parseLegacyToast({ message: "x".repeat(513) })).toThrow();
  });

  it("writes a notice as the one-line toast an older host understands", () => {
    expect(
      legacyToastFor({
        tone: "progress",
        title: "Reconnecting",
        cause: "The host went away",
        reference: "r1",
        key: "k",
        actions: [{ id: "a", label: "A" }],
      }),
    ).toEqual({
      message: "Reconnecting: The host went away (ref r1)",
      tone: "info",
    });
    expect(
      legacyToastFor({
        tone: "error",
        title: "x".repeat(120),
        cause: "y".repeat(200),
        reference: "z".repeat(64),
      }).message.length,
    ).toBeLessThanOrEqual(512);
  });
});
