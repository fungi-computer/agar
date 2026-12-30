import { describe, expect, it } from "vitest";

import {
  agentLineMeta,
  authorKey,
  authorMemberId,
  authorMeta,
  isAgentLine,
  isChannelParty,
  type FungiAuthor,
  FungiMessageMetaSchema,
  messageAuthor,
  messageDisplayAuthor,
  messageWorkOrigin,
  mayReceiveMemberGuidance,
  mergeWorkMetadata,
  messageDelegationReply,
  messageNotice,
  messageWriter,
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

describe("unknown work origin", () => {
  it("keeps a continuation line's own verified reply while inheriting only its parent's work facts", () => {
    const reply = {
      author: { kind: "agent", id: "child", name: "Child" },
      delegation: {
        ancestors: ["parent"],
        maxDepth: 4,
        reply: {
          agentId: "child",
          sessionId: "child-session",
          commandId: "child-work",
          outcome: "completed",
        },
      },
    } as const;
    const line = FungiMessageMetaSchema.parse(reply);
    const merged = mergeWorkMetadata(line, outside, "continuation");
    expect(merged?.author).toEqual(reply.author);
    expect(merged?.delegation?.reply).toEqual(reply.delegation.reply);
    expect(merged?.workOrigin).toEqual(outside.workOrigin);
    expect(
      mergeWorkMetadata(undefined, line, "continuation")?.delegation?.reply,
    ).toBeUndefined();
  });

  it("keeps a host update's notice on its own line, not on work it joins", () => {
    const line = {
      author: { kind: "app", id: "notes", name: "Notes" },
      notice: "It ran once.",
    };
    expect(messageNotice(line)).toBe("It ran once.");
    expect(
      messageNotice({ author: { kind: "app", id: "notes", name: "Notes" } }),
    ).toBeUndefined();
    const asked = { author: { kind: "member", id: "sam", name: "Sam" } };
    expect(messageNotice(mergeWorkMetadata(line, asked, "continuation"))).toBe(
      "It ran once.",
    );
    expect(messageNotice(mergeWorkMetadata(line, undefined, "unknown"))).toBe(
      "It ran once.",
    );
    for (const merged of [
      mergeWorkMetadata(asked, line),
      mergeWorkMetadata(undefined, line),
      mergeWorkMetadata(line, asked),
      mergeWorkMetadata(asked, line, "continuation"),
      mergeWorkMetadata(undefined, line, "unknown"),
    ])
      expect(messageNotice(merged)).toBeUndefined();
  });

  it("names nobody for a line the host worded, also when it continues work", () => {
    const olga = { kind: "member", id: "olga", name: "Olga" } as const;
    const asked = { author: { kind: "member", id: "sam", name: "Sam" } };
    const line = { author: olga, hostWorded: true };
    expect(messageWriter(line)).toBeNull();
    expect(messageWriter(mergeWorkMetadata(line, asked, "continuation"))).toBe(
      null,
    );
    // The mark never passes to somebody else's line, or to work it joins.
    expect(messageWriter(mergeWorkMetadata(asked, line, "continuation"))).toBe(
      "member:sam",
    );
    expect(messageWriter(mergeWorkMetadata(undefined, line))).toBe(
      "member:olga",
    );
    expect(messageWriter({ author: olga })).toBe("member:olga");
    expect(messageWriter(undefined)).toBe("unknown");
  });

  it("lets the host mark an unavailable earlier cause without guessing its data", () => {
    expect(mergeWorkMetadata(undefined, undefined, "unknown")).toEqual({
      workOrigin: { kind: "unknown" },
    });
  });

  const unknown = { workOrigin: { kind: "unknown" } } as const;
  const outside = {
    workOrigin: {
      kind: "outside",
      sources: [
        {
          provider: "web",
          bindingId: "binding_web",
          sessionId: "visitor_session",
        },
      ],
    },
  } as const;

  it("represents missing provenance without inventing a member or binding", () => {
    expect(FungiMessageMetaSchema.safeParse(unknown).success).toBe(true);
    expect(messageWorkOrigin(unknown)).toEqual({ kind: "unknown" });
    expect(messageAuthor(unknown)).toBeUndefined();
  });

  it("keeps unknown authority and every known binding when causes join", () => {
    expect(
      mergeWorkMetadata(
        undefined,
        mergeWorkMetadata(unknown, outside),
        "continuation",
      ),
    ).toEqual({
      workOrigin: {
        kind: "unknown",
        sources: [
          {
            provider: "web",
            bindingId: "binding_web",
            sessionId: "visitor_session",
          },
        ],
      },
    });
  });

  it("cannot erase unknown through a steer, while a separate member input is known", () => {
    const member = authorMeta({ kind: "member", id: "ada", name: "Ada" });
    expect(mergeWorkMetadata(unknown, member)?.workOrigin).toEqual({
      kind: "unknown",
    });
    expect(mergeWorkMetadata(member, unknown)?.workOrigin).toEqual({
      kind: "unknown",
    });
    expect(messageWorkOrigin(member)).toBeUndefined();
  });
});

describe("a line the host words as the Agent", () => {
  const shiitake = { id: "agent_one", name: "Shiitake" };
  const line = agentLineMeta(shiitake);

  it("is the Agent's own only in that Agent's chat", () => {
    expect(FungiMessageMetaSchema.parse(line)).toEqual(line);
    expect(isAgentLine(line, "agent_one")).toBe(true);
    expect(isAgentLine(line, "agent_two")).toBe(false);
    expect(isAgentLine(line, undefined)).toBe(false);
    expect(
      isAgentLine(
        authorMeta({ kind: "member", id: "agent_one", name: "Ada" }),
        "agent_one",
      ),
    ).toBe(false);
    expect(isAgentLine(undefined, "agent_one")).toBe(false);
  });

  it("names nobody over it and counts nobody as its writer", () => {
    expect(messageDisplayAuthor(line)).toBeUndefined();
    expect(messageWriter(line)).toBeNull();
    // Another Agent's message to this one still says who sent it.
    expect(
      messageDisplayAuthor(authorMeta({ kind: "agent", ...shiitake })),
    ).toMatchObject({ name: "Shiitake", kind: "agent" });
  });
});

it("keeps member guidance with accepted private member work, never unknown or outside work", () => {
  expect(
    mayReceiveMemberGuidance({
      commandId: "member-work",
      outsideSession: false,
      meta: undefined,
    }),
  ).toBe(true);
  expect(
    mayReceiveMemberGuidance({
      commandId: "member-work",
      outsideSession: true,
      meta: undefined,
    }),
  ).toBe(false);
  expect(
    mayReceiveMemberGuidance({
      commandId: null,
      outsideSession: false,
      meta: undefined,
    }),
  ).toBe(false);
  expect(
    mayReceiveMemberGuidance({
      commandId: "unknown-work",
      outsideSession: false,
      meta: { workOrigin: { kind: "unknown" } },
    }),
  ).toBe(false);
  expect(
    mayReceiveMemberGuidance({
      commandId: "outside-work",
      outsideSession: false,
      meta: {
        workOrigin: {
          kind: "outside",
          sources: [
            {
              sessionId: "visitor-session",
              bindingId: "website-binding",
              provider: "web",
            },
          ],
        },
      },
    }),
  ).toBe(false);
});

describe("a reply that was never delivered", () => {
  const delivery = (reply: Record<string, MessageMetaValue>) => ({
    delegation: { ancestors: [], maxDepth: 1, reply },
  });
  const notice = {
    agentId: "child",
    outcome: "undeliverable",
    reason: "recipient_offline",
  };

  it("is read with its reason, with or without the recipient's conversation", () => {
    for (const reply of [
      notice,
      { ...notice, sessionId: "late" },
      { ...notice, reason: "recipient_left" },
    ])
      expect(messageDelegationReply(delivery(reply))).toEqual(reply);
  });

  it("names no command and only a known reason", () => {
    const refused: Record<string, MessageMetaValue>[] = [
      { ...notice, commandId: "command" },
      { ...notice, reason: "recipient_busy" },
      { agentId: "child", outcome: "undeliverable" },
      { agentId: "child", outcome: "completed", sessionId: "late" },
    ];
    for (const reply of refused)
      expect(FungiMessageMetaSchema.safeParse(delivery(reply)).success).toBe(
        false,
      );
  });
});
describe("a member taking over work of unknown origin", () => {
  const member = {
    author: {
      kind: "member",
      id: "m",
      name: "Member",
      authority: { kind: "team", role: "member" },
    },
  } as const;
  const source = { sessionId: "visitor", bindingId: "web", provider: "web" };

  it("uses the member's current identity, not the old work's identity", () => {
    expect(
      mergeWorkMetadata(member, { workOrigin: { kind: "unknown" } }, "resume"),
    ).toEqual(member);
  });

  const outsideCauses: MessageMetaValue[] = [
    { workOrigin: { kind: "outside", sources: [source] } },
    { workOrigin: { kind: "unknown", sources: [source] } },
    {
      author: { kind: "channel", channel: "visitor", id: "v", name: "Visitor" },
    },
  ];
  it.each(outsideCauses)(
    "never takes over a known outside cause: %j",
    (previous) => {
      expect(mergeWorkMetadata(member, previous, "resume")).toEqual(previous);
    },
  );
});
