import { describe, expect, it } from "vitest";

import {
  authorKey,
  authorMemberId,
  authorMeta,
  isChannelParty,
  type FungiAuthor,
  FungiMessageMetaSchema,
  messageAuthor,
  type MessageMetaValue,
} from "./agents.js";

describe("Fungi message metadata", () => {
  it("retains a translated request's original identity without obscuring its author", () => {
    const meta = {
      ...authorMeta({
        kind: "channel",
        channel: "visitor",
        id: "visitor_one",
        name: "Visitor",
      }),
      sourceRequestId: "composer-original",
    };
    expect(FungiMessageMetaSchema.parse(meta)).toEqual(meta);
    expect(messageAuthor(meta)).toEqual(meta.author);
    expect(
      FungiMessageMetaSchema.safeParse({ ...meta, sourceRequestId: "" })
        .success,
    ).toBe(false);
    expect(
      FungiMessageMetaSchema.safeParse({
        ...meta,
        sourceRequestId: "x".repeat(257),
      }).success,
    ).toBe(false);
  });

  it("reads the author the host attached", () => {
    expect(
      messageAuthor({
        author: { kind: "member", id: "user_ada", name: "Ada" },
      }),
    ).toEqual({
      kind: "member",
      id: "user_ada",
      name: "Ada",
    });
  });

  it("names no author for absent, foreign or malformed metadata", () => {
    const cases: readonly (MessageMetaValue | undefined)[] = [
      undefined,
      null,
      "Ada",
      { author: { id: "", name: "Ada" } },
      { author: { id: "user_ada", name: "Ada", role: "admin" } },
      { visitor: "x" },
    ];
    for (const meta of cases) expect(messageAuthor(meta)).toBeUndefined();
  });

  it("round-trips every author kind the host stamps", () => {
    const authors: readonly FungiAuthor[] = [
      { kind: "member", id: "u1", name: "Ada" },
      { kind: "team-key", id: "k1", name: "Key" },
      { kind: "app", id: "i1", name: "App" },
      { kind: "agent", id: "a1", name: "Agent" },
      { kind: "system", id: "hub/system", name: "Hub/system" },
      { kind: "channel", channel: "player", id: "p1", name: "Player" },
    ];
    for (const author of authors)
      expect(messageAuthor(authorMeta(author))).toEqual(author);
  });

  it("never reads an id's text as a kind", () => {
    const party = messageAuthor(
      authorMeta({
        kind: "channel",
        channel: "player",
        id: "member:owner",
        name: "Player",
      }),
    );
    expect(authorMemberId(party)).toBeNull();
    expect(isChannelParty(party, "player", "member:owner")).toBe(true);
    expect(isChannelParty(party, "visitor", "member:owner")).toBe(false);
    expect(authorMemberId({ kind: "member", id: "owner", name: "O" })).toBe(
      "owner",
    );
    expect(authorKey({ kind: "member", id: "x", name: "X" })).not.toBe(
      authorKey({ kind: "agent", id: "x", name: "X" }),
    );
  });

  it("refuses an author with no kind, an unknown kind, or a stray field", () => {
    const authors: readonly Record<string, string>[] = [
      { id: "x", name: "X" },
      { kind: "operator", id: "x", name: "X" },
      { kind: "member", id: "x", name: "X", channel: "visitor" },
      { kind: "channel", id: "x", name: "X" },
    ];
    for (const author of authors)
      expect(messageAuthor({ author })).toBeUndefined();
  });

  it("is a Standard Schema a Shiitake host can supply as its metadata schema", () => {
    const author = { kind: "member", id: "user_ada", name: "Ada" };
    expect(FungiMessageMetaSchema["~standard"].validate({ author })).toEqual({
      value: { author },
    });
    const invalid = FungiMessageMetaSchema["~standard"].validate({ author: 1 });
    expect("issues" in invalid && invalid.issues !== undefined).toBe(true);
  });
});
