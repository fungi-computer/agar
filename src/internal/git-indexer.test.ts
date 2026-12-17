import * as git from "isomorphic-git";
import { expect, it } from "vitest";
import { boundedGitIndexer } from "./git-indexer.js";

it("admits the patched indexer, which refuses a pack beyond its limits", async () => {
  await expect(boundedGitIndexer(() => Promise.resolve(git))).resolves.toBe(
    git,
  );
});

it("refuses an indexer that ignores resource limits, so no pack is admitted", async () => {
  // An install without Botanical's isomorphic-git patch ignores `limits`.
  // Model it with the real indexer, called without them.
  const unbounded = {
    init: git.init,
    indexPack: ({ fs, dir, filepath }: Parameters<typeof git.indexPack>[0]) =>
      git.indexPack({ fs, dir, filepath }),
  };
  await expect(
    boundedGitIndexer(() => Promise.resolve(unbounded)),
  ).rejects.toThrow("Git pack admission cannot enforce resource limits");
});
