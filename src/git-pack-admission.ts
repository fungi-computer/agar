import type { GitExchangeRequest, GitExchangeResponse } from "./git.js";
import type { GitIndexer } from "./internal/git-indexer.js";

import { AppError } from "./errors.js";
import { advertisedRefs } from "./git-wire.js";

/** A pack requires repository data outside its own charged bytes; its denied lookup remains the cause. */
export class GitPackNeedsBase extends AppError {
  constructor(cause: unknown) {
    super(
      "This Git push is not self-contained. Retry with git push --no-thin.",
      { code: "INVALID_ARGUMENT", retryable: false, cause },
    );
  }
}

/** Bounded pack decoding refused before retaining oversized inflated objects. */
export class GitPackResourceLimitError extends AppError {
  constructor(cause: unknown) {
    super(
      "This Git push expands beyond this App's safe Git unpacking limit. Use smaller objects or add credit.",
      { code: "INVALID_ARGUMENT", retryable: false, cause },
    );
  }
}

/** Resource bounds the indexer enforces while it decodes an untrusted pack. */
export type GitPackLimits = Readonly<{
  maxObjectBytes: number;
  maxInflatedBytes: number;
  maxObjects: number;
  maxDepth: number;
  maxDeltaOperations: number;
}>;

// Loaded once, on the first nonempty pack, and only if it enforces limits.
let indexer: Promise<GitIndexer> | undefined;

/** Validate with the maintained Git indexer in an isolated object store: no repository base can be supplied. */
export async function requireSelfContainedGitPack(
  pack: Uint8Array,
  limits: GitPackLimits,
): Promise<void> {
  if (pack.byteLength === 0) return;
  await indexSelfContainedPack(pack, limits);
}

/** The indexed objects of one bounded, self-contained pack. */
async function indexSelfContainedPack(pack: Uint8Array, limits: GitPackLimits) {
  const { boundedGitIndexer, indexInMemory, isPackResourceLimit } =
    await import("./internal/git-indexer.js");
  indexer ??= boundedGitIndexer(() => import("isomorphic-git"));
  let external: GitPackNeedsBase | undefined;
  // indexPack catches unresolved delta errors internally. Remember the denied
  // external-object read and refuse even if it returns a partial index.
  let indexed;
  try {
    indexed = await indexInMemory(
      await indexer,
      pack,
      limits,
      (raw, paths) => ({
        promises: {
          ...raw.promises,
          readFile: async (path, options) => {
            if (path.startsWith(paths.objects) && path !== paths.pack) {
              external = new GitPackNeedsBase({ externalBase: path });
              throw external;
            }
            return raw.promises.readFile(path, options);
          },
        },
      }),
    );
  } catch (cause) {
    if (external !== undefined) throw external;
    if (isPackResourceLimit(cause)) throw new GitPackResourceLimitError(cause);
    throw cause;
  }
  if (external !== undefined) throw external;
  return indexed;
}

/** Why one branch update would lose commits the branch already holds. */
export type GitHistoryLoss = Readonly<{
  ref: string;
  loss: "delete" | "rewrite" | "moved" | "too-far";
}>;

/** What the history check reads: the host's own refs and stored commits. */
export type GitHistoryStore = Readonly<{
  /** Smart HTTP, used only for the ref advertisement. */
  exchange(
    repo: string,
    request: GitExchangeRequest,
  ): Promise<GitExchangeResponse>;
  /** One stored commit's parents; null when the repository has no such commit. */
  readCommit(
    repo: string,
    oid: string,
  ): Promise<Readonly<{ parents: readonly string[] }> | null>;
}>;

/** Stored commits one update may read before it is refused as too far. */
const HISTORY_READS = 1000;
const absent = "0".repeat(40);

/**
 * The updates of one push that would delete a branch or move it somewhere that
 * does not descend from its tip. The tip is the one the host reads now, never
 * the client's claim. Only the pushed pack is decoded, within `limits`; stored
 * history is walked commit by commit, so a large repository costs nothing.
 */
export async function gitHistoryLosses(
  store: GitHistoryStore,
  repo: string,
  updates: readonly Readonly<{ ref: string; before: string; after: string }>[],
  pack: Uint8Array,
  limits: GitPackLimits,
  /** The host's gate around holding the pack unpacked; the walk is outside it. */
  unpacking: <T>(unpack: () => Promise<T>) => Promise<T> = (unpack) => unpack(),
): Promise<GitHistoryLoss[]> {
  const advertised = await store.exchange(repo, {
    service: "upload-pack",
    phase: "advertise",
    body: null,
    headers: {},
  });
  if (advertised.status !== 200)
    throw new Error("Git advertisement unavailable");
  const tips = advertisedRefs(advertised.body);
  const losses: GitHistoryLoss[] = [];
  let pushed: ((oid: string) => Promise<readonly string[] | null>) | undefined;
  for (const { ref, before, after } of updates) {
    const tip = tips.get(ref) ?? absent;
    if (after === absent) losses.push({ ref, loss: "delete" });
    else if (tip !== before) losses.push({ ref, loss: "moved" });
    else if (tip !== absent && tip !== after) {
      pushed ??= await unpacking(() =>
        packParents(
          pack,
          updates.map((update) => update.after),
          limits,
        ),
      );
      const found = await descends(store, repo, pushed, after, tip);
      if (found !== "yes")
        losses.push({ ref, loss: found === "no" ? "rewrite" : "too-far" });
    }
  }
  return losses;
}

/**
 * The parents of the pushed commits one pack holds, null for any other object
 * ID. Only these IDs are kept: the unpacked objects are dropped on return.
 */
async function packParents(
  pack: Uint8Array,
  heads: readonly string[],
  limits: GitPackLimits,
) {
  const known = new Map<string, readonly string[]>();
  const lookup = (oid: string) => Promise.resolve(known.get(oid) ?? null);
  if (pack.byteLength === 0) return lookup;
  const [indexed, git] = await Promise.all([
    indexSelfContainedPack(pack, limits),
    import("isomorphic-git"),
  ]);
  const cache = {};
  // The walk appends parents to the queue it is reading.
  const queue = [...heads];
  for (const oid of queue) {
    if (known.has(oid) || oid === absent) continue;
    try {
      const { commit } = await git.readCommit({ ...indexed, oid, cache });
      known.set(oid, commit.parent);
      for (const parent of commit.parent) queue.push(parent);
    } catch (cause) {
      if (cause instanceof git.Errors.NotFoundError) continue;
      throw cause;
    }
  }
  return lookup;
}

/** Whether `tip` is `after` or one of its ancestors. */
async function descends(
  store: GitHistoryStore,
  repo: string,
  pushed: (oid: string) => Promise<readonly string[] | null>,
  after: string,
  tip: string,
): Promise<"yes" | "no" | "too-far"> {
  const seen = new Set<string>();
  const queue = [after];
  let reads = 0;
  // The walk appends parents to the queue it is reading.
  for (const oid of queue) {
    if (oid === tip) return "yes";
    if (seen.has(oid)) continue;
    seen.add(oid);
    let parents = await pushed(oid);
    if (parents === null) {
      reads += 1;
      if (reads > HISTORY_READS) return "too-far";
      parents = (await store.readCommit(repo, oid))?.parents ?? [];
    }
    // The tip itself needs no read: meeting it as a parent is enough.
    if (parents.includes(tip)) return "yes";
    queue.push(...parents);
  }
  return "no";
}
