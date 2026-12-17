import type { GitIndexer } from "./internal/git-indexer.js";

import { AppError } from "./errors.js";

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
  const { boundedGitIndexer, indexInMemory, isPackResourceLimit } =
    await import("./internal/git-indexer.js");
  indexer ??= boundedGitIndexer(() => import("isomorphic-git"));
  let external: GitPackNeedsBase | undefined;
  // indexPack catches unresolved delta errors internally. Remember the denied
  // external-object read and refuse even if it returns a partial index.
  try {
    await indexInMemory(await indexer, pack, limits, (raw, paths) => ({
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
    }));
  } catch (cause) {
    if (external !== undefined) throw external;
    if (isPackResourceLimit(cause)) throw new GitPackResourceLimitError(cause);
    throw cause;
  }
  if (external !== undefined) throw external;
}
