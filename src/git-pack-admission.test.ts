import { expect, it } from "vitest";
import { pktLine } from "./git-wire.js";
import { gitHistoryLosses } from "./git-pack-admission.js";

const limits = {
  maxObjectBytes: 1024,
  maxInflatedBytes: 1024,
  maxObjects: 16,
  maxDepth: 16,
  maxDeltaOperations: 16,
};
const tip = "a".repeat(40);
const other = "b".repeat(40);
const none = "0".repeat(40);
const store = {
  exchange: () =>
    Promise.resolve({
      status: 200,
      headers: {},
      body: new TextEncoder().encode(
        `${pktLine(`${tip} refs/heads/main\0report-status\n`)}0000`,
      ),
    }),
  readCommit: () => Promise.resolve(null),
};

it("judges a push by the tip the host holds, not the old ID the client sent", async () => {
  // A client may claim any old ID, including its own new commit.
  for (const before of [other, none])
    expect(
      await gitHistoryLosses(
        store,
        "readme",
        [{ ref: "refs/heads/main", before, after: other }],
        new Uint8Array(),
        limits,
      ),
    ).toEqual([{ ref: "refs/heads/main", loss: "moved" }]);
});
