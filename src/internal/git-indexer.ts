import type * as Git from "isomorphic-git";
import type { GitPackLimits } from "../git-pack-admission.js";
import type { MemoryFs } from "./memory-fs.js";

import * as z from "zod";

/** The two isomorphic-git operations pack admission uses. */
export type GitIndexer = Pick<typeof Git, "indexPack" | "init">;

/** Where an indexed pack lives, so a caller can refuse reads outside it. */
export type IndexedPaths = Readonly<{ objects: string; pack: string }>;

/** The patched indexer's typed refusal: a pack beyond one of its limits. */
export const isPackResourceLimit = (cause: unknown): boolean =>
  z.object({ code: z.literal("PACK_RESOURCE_LIMIT") }).safeParse(cause).success;

/** Index `pack` alone in a fresh in-memory repository; `guard` may wrap its filesystem. */
export async function indexInMemory(
  indexer: GitIndexer,
  pack: Uint8Array,
  limits: GitPackLimits,
  guard: (fs: MemoryFs, paths: IndexedPaths) => MemoryFs = (fs) => fs,
): Promise<Readonly<{ fs: MemoryFs; dir: string }>> {
  const { memoryFs } = await import("./memory-fs.js");
  const raw = memoryFs();
  const dir = "/quota";
  await raw.promises.mkdir(dir);
  await indexer.init({ fs: raw, dir });
  const filepath = ".git/objects/pack/incoming.pack";
  const paths = {
    objects: `${dir}/.git/objects/`,
    pack: `${dir}/${filepath}`,
  };
  await raw.promises.writeFile(paths.pack, pack);
  await indexer.indexPack({ fs: guard(raw, paths), dir, filepath, limits });
  return { fs: raw, dir };
}

/**
 * Load the indexer and prove it enforces resource limits: the limits come from
 * this repository's isomorphic-git patch, and an install without it ignores
 * them. A header announcing two objects must be refused under a one-object
 * limit, or no pack may be admitted.
 */
export async function boundedGitIndexer(
  load: () => Promise<GitIndexer>,
): Promise<GitIndexer> {
  const indexer = await load();
  const probe = new Uint8Array(32);
  probe.set([0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 2]);
  try {
    await indexInMemory(indexer, probe, {
      maxObjectBytes: 1,
      maxInflatedBytes: 1,
      maxObjects: 1,
      maxDepth: 1,
      maxDeltaOperations: 1,
    });
  } catch (cause) {
    if (isPackResourceLimit(cause)) return indexer;
    throw new Error("Git pack admission cannot enforce resource limits", {
      cause,
    });
  }
  throw new Error("Git pack admission cannot enforce resource limits");
}
