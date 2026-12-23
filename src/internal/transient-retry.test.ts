import { expect, it } from "vitest";
import { readAppFailure } from "../errors.js";
import { homeInstructionsFailure } from "../failure.js";
import { AppFailureCodec } from "./failure-codec.js";
import { retryTransientRead } from "./transient-retry.js";

/** The error a page holds after the host's own HTTP answer. */
const refused = (...input: Parameters<typeof homeInstructionsFailure>) =>
  readAppFailure(AppFailureCodec.toResponse(homeInstructionsFailure(...input)));

it("tries a read again while the Computer's refusal says it may pass, three times at most", async () => {
  const error = await refused("read", "unavailable");
  expect(error.code).toBe("COMPUTER_REFUSED");
  expect([0, 1, 2, 3].map((count) => retryTransientRead(count, error))).toEqual(
    [true, true, true, false],
  );
});

it("keeps a Computer refusal that will not pass final", async () => {
  for (const error of [
    await refused("read", "read_only"),
    await refused("read", "storage_full"),
    // An unconfirmed save may have been saved.
    await refused("save", "timed_out"),
    await refused("save", "unavailable"),
  ])
    expect(retryTransientRead(0, error)).toBe(false);
});
