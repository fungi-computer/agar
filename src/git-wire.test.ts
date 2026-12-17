import { expect, test } from "vitest";
import {
  parseReceivePack,
  acceptedRefs,
  readReceivePackReport,
  readPacketLines,
  refusalReport,
  sideBandChunks,
} from "./git-wire.js";

const pkt = (line: string) =>
  (line.length + 4).toString(16).padStart(4, "0") + line;
test("receive-pack refuses the whole command section when a signed command is unsupported", () => {
  const bytes = new TextEncoder().encode(
    pkt("push-cert\0report-status\n") +
      pkt(`${"0".repeat(40)} ${"a".repeat(40)} refs/heads/main\n`) +
      "0000",
  );
  expect(parseReceivePack(bytes)).toEqual({
    kind: "invalid",
    reason: "push-cert",
  });
});

test("whole-push refusal keeps classic side-band packets within the Git wire bound", () => {
  const updates = Array.from({ length: 256 }, (_, n) => ({
    ref: `refs/heads/${"branch".repeat(120)}-${String(n)}`,
    before: "0".repeat(40),
    after: "a".repeat(40),
  }));
  const report = refusalReport(
    {
      allowed: false,
      refused: [
        {
          ref: updates.at(0)?.ref ?? "refs/heads/missing",
          message: "open a Change",
        },
      ],
    },
    updates,
    ["side-band"],
  );
  const packets = readPacketLines(report, false);
  expect(packets.length).toBeGreaterThan(1);
  expect(
    packets.every((packet) => packet[0] === 1 && packet.length + 4 <= 1000),
  ).toBe(true);
});

test("receive-pack reads the commands after a shallow repository's graft boundaries", () => {
  // `git push` from a `--depth 1` clone sends its shallow boundary first.
  const base = "1c6479119653aa6e5c5b5fca1999a8f8419a3588";
  const head = "fabfc10d53d96040182a47c0e0d3a4a4b1e0c111";
  const bytes = new TextEncoder().encode(
    pkt(`shallow ${base}\n`) +
      pkt(
        `${base} ${head} refs/heads/storyboard-drafts\0 report-status-v2 side-band-64k quiet object-format=sha1 agent=git/2.47.3\n`,
      ) +
      "0000PACK",
  );
  expect(parseReceivePack(bytes)).toEqual({
    kind: "ok",
    pack: new TextEncoder().encode("PACK"),
    updates: [
      { before: base, after: head, ref: "refs/heads/storyboard-drafts" },
    ],
    capabilities: [
      "report-status-v2",
      "side-band-64k",
      "quiet",
      "object-format=sha1",
      "agent=git/2.47.3",
    ],
  });
});

test("receive-pack refuses shallow boundaries without a command", () => {
  const bytes = new TextEncoder().encode(
    pkt(`shallow ${"a".repeat(40)}\n`) + "0000",
  );
  expect(parseReceivePack(bytes)).toEqual({
    kind: "invalid",
    reason: "unparsable",
  });
});

test("receive-pack refuses a shallow boundary after the first command", () => {
  const bytes = new TextEncoder().encode(
    pkt(
      `${"0".repeat(40)} ${"a".repeat(40)} refs/heads/main\0report-status\n`,
    ) +
      pkt(`shallow ${"b".repeat(40)}\n`) +
      "0000",
  );
  expect(parseReceivePack(bytes)).toEqual({
    kind: "invalid",
    reason: "unparsable",
  });
});

test("receive-pack reads a lone flush as git's pre-flight probe for a chunked push", () => {
  expect(parseReceivePack(new TextEncoder().encode("0000"))).toEqual({
    kind: "probe",
  });
  expect(parseReceivePack(new TextEncoder().encode("0000PACK"))).toEqual({
    kind: "invalid",
    reason: "unparsable",
  });
});

const bytes = (text: string) => new TextEncoder().encode(text);
const report = (lines: readonly string[]) =>
  bytes(lines.map((line) => pkt(`${line}\n`)).join("") + "0000");

test.each([
  bytes(pkt("unpack ok\n") + pkt("ok refs/heads/main\n").slice(0, -2)),
  bytes(pkt("unpack ok\n") + pkt("ok refs/heads/main\n")),
  report(["unpack invalid pack", "ok refs/heads/main"]),
  bytes(
    new TextDecoder().decode(report(["unpack ok", "ok refs/heads/main"])) +
      "trailing",
  ),
  report(["ok refs/heads/main"]),
  report(["unpack ok", "ng refs/heads/main rejected"]),
  report(["unpack ok", "ok refs/heads/main", "option unknown field"]),
])("incomplete or failed reports cannot acknowledge a commit (%#)", (body) => {
  expect([...acceptedRefs(body, false)]).toEqual([]);
});

test("partial acceptance reports only accepted refs", () => {
  expect([
    ...acceptedRefs(
      report([
        "unpack ok",
        "ok refs/heads/main",
        "ng refs/heads/other rejected",
      ]),
      false,
    ),
  ]).toEqual(["refs/heads/main"]);
});

test("sideband fragments are joined before decoding the report", () => {
  const inner = new TextDecoder().decode(
    report(["unpack ok", "ok refs/heads/main"]),
  );
  const outer = bytes(
    pkt("\x01" + inner.slice(0, 7)) +
      pkt("\x02writing objects\n") +
      pkt("\x01" + inner.slice(7)) +
      "0000",
  );
  expect([...acceptedRefs(outer, true)]).toEqual(["refs/heads/main"]);
  expect([...acceptedRefs(outer.slice(0, -1), true)]).toEqual([]);
  const fatal = bytes(
    pkt("\x01" + inner) + pkt("\x03provider failed\n") + "0000",
  );
  expect([...acceptedRefs(fatal, true)]).toEqual([]);
});

test("report-status-v2 preserves the provider's rewritten ref and commit", () => {
  const commit = "b".repeat(40);
  expect(
    readReceivePackReport(
      report([
        "unpack ok",
        "ok refs/heads/review",
        "option refname refs/heads/main",
        `option old-oid ${"a".repeat(40)}`,
        `option new-oid ${commit}`,
        "option forced-update",
      ]),
      false,
      true,
    ),
  ).toEqual([
    {
      sourceRef: "refs/heads/review",
      ref: "refs/heads/main",
      commit,
      previous: "a".repeat(40),
    },
  ]);
});

test("v1 does not accept unnegotiated rewritten-ref options", () => {
  expect(
    readReceivePackReport(
      report([
        "unpack ok",
        "ok refs/heads/main",
        `option new-oid ${"a".repeat(40)}`,
      ]),
      false,
    ),
  ).toEqual([]);
});

test("a complete report can acknowledge every command admitted by the decoder", () => {
  const refs = Array.from(
    { length: 256 },
    (_, index) => `refs/heads/branch-${String(index)}`,
  );
  expect([
    ...acceptedRefs(
      report(["unpack ok", ...refs.map((ref) => `ok ${ref}`)]),
      false,
    ),
  ]).toEqual(refs);
});

test("v2 can report multiple real refs for the same pseudo-ref", () => {
  expect(
    readReceivePackReport(
      report([
        "unpack ok",
        "ok refs/for/main",
        "option refname refs/heads/main",
        `option new-oid ${"a".repeat(40)}`,
        "ok refs/for/main",
        "option refname refs/heads/audit",
        `option new-oid ${"b".repeat(40)}`,
      ]),
      false,
      true,
    ),
  ).toEqual([
    {
      sourceRef: "refs/for/main",
      ref: "refs/heads/main",
      commit: "a".repeat(40),
      previous: null,
    },
    {
      sourceRef: "refs/for/main",
      ref: "refs/heads/audit",
      commit: "b".repeat(40),
      previous: null,
    },
  ]);
});

test.each([1, 3, 1024])(
  "streams upload-pack data across %i-byte producer chunks",
  async (chunkSize) => {
    const body = new TextEncoder().encode(
      pkt("NAK\n") + pkt("\x01PACKdata") + "0000",
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < body.byteLength; offset += chunkSize)
          controller.enqueue(body.subarray(offset, offset + chunkSize));
        controller.close();
      },
    });
    let data = "";
    for await (const chunk of sideBandChunks(stream))
      data += new TextDecoder().decode(chunk);
    expect(data).toBe("PACKdata");
  },
);

test.each([
  [pkt("\x03provider refused snapshot"), "provider refused snapshot"],
  ["0009\x01pac", "Truncated Git side-band packet"],
])(
  "keeps the provider or framing cause while streaming %s",
  async (body, reason) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    const read = async () => {
      for await (const chunk of sideBandChunks(stream))
        expect(chunk).toBeInstanceOf(Uint8Array);
    };
    await expect(read()).rejects.toThrow(reason);
  },
);
