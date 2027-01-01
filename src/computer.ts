import { defineCapability } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
  rpcVoid,
} from "./internal/rpc-contract.js";
import * as z from "zod";
import { EventSource } from "eventsource";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type {
  CapabilityContract,
  CapabilityDirectory,
} from "./capabilities.js";
import {
  readAppFile,
  writeAppFile,
  type AppFileRead,
  type AppFileWrite,
} from "./files.js";
import { restoringAppError } from "./internal/app-error-restore.js";
import { rpcFetchHandleSchema } from "./internal/rpc-fetch-handle.js";
import {
  appFailureCode,
  appFailureToError,
  isCreditCause,
  reportCatchFailure,
} from "./failure.js";
import {
  AppError,
  describeAppError,
  readAppFailure,
  type AppErrorCode,
} from "./errors.js";
import {
  appComputerRefusalCodeSchema,
  computerCreateOutcomeSchema,
  computerQueueNotice,
  computerRefusalMessage,
  computerCreditNeedSchema,
  computerSizeOfferSchema,
  computerUnreachableMessage,
  type ComputerCreateInput,
  type ComputerCreateOutcome,
  type ComputerCreditNeed,
  type ComputerSizeHostOffer,
} from "./computer-contracts.js";

// Schema and capability constructors allocate local immutable descriptors.
// Unused Computer capabilities can leave a page bundle without changing admission.
export const computerListingSchema = /* @__PURE__ */ Schema.Struct({
  path: Schema.String,
  entries: /* @__PURE__ */ Schema.Array(
    /* @__PURE__ */ Schema.Struct({
      name: Schema.String,
      type: /* @__PURE__ */ Schema.Literals(["file", "directory", "symlink"]),
      size: Schema.Number,
      modifiedAt: Schema.Number,
    }),
  ),
  nextOffset: /* @__PURE__ */ Schema.NullOr(Schema.Number),
});

export type ComputerListing = Schema.Schema.Type<typeof computerListingSchema>;

/**
 * A live object capability carrying the selected Computer's file change
 * stream, adapted to Fetch so it can drive an `EventSource`. The stream says
 * only that the files changed (a revision number), never which ones.
 */
export type ComputerFileChangesHandle = Disposable & {
  /** Forward one `EventSource` request to the host's change stream. */
  fetch(request: Request): Promise<Response>;
  /** Release the change stream's underlying object capability. */
  close(): Promise<void>;
};

export const computerList: CapabilityContract<{
  list(input: {
    path: string;
    limit: number;
    offset: number;
  }): Promise<ComputerListing>;
  /**
   * Open the Computer's file change stream. Optional: a host without one
   * leaves it out, and its Apps re-read on focus instead.
   */
  changes?(): Promise<ComputerFileChangesHandle>;
}> = /* @__PURE__ */ defineCapability(
  "computer.list",
  1,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      changes: rpcMethod(rpcFetchHandleSchema).optional(),
      list: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerListingSchema)(value),
            ),
        ),
      ),
    }),
  ),
);

const computerFileRevisionSchema = /* @__PURE__ */ Schema.Struct({
  revision: Schema.Number,
});

/**
 * How long a view waits before it asks once more after the Computer answered
 * busy (429): longer than one server wait, so the caller's own parked waits
 * have ended by then.
 */
const computerFilesBusyRetryMs = 25_000;

/**
 * Hear the selected Computer's files change, from any door (an Agent's file
 * tool, a command, another App). `changed` runs on each new revision after the
 * first; a reconnect that missed changes counts as one. A host without a
 * change stream, or one that refuses it, stays quiet: the caller keeps its own
 * re-read on focus. A busy Computer (429) is asked once more 25 s later;
 * a second refusal stops. Returns the function that stops watching.
 */
export function watchComputerFiles(
  capabilities: CapabilityDirectory,
  changed: () => void,
): () => void {
  if (!capabilities.has(computerList)) return () => undefined;
  let stopped = false;
  let events: EventSource | undefined;
  let handle: ComputerFileChangesHandle | undefined;
  let seen: number | undefined;
  let busyRetried = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const release = (opened: ComputerFileChangesHandle) => {
    void opened
      .close()
      .catch((cause: unknown) => {
        reportCatchFailure("computer.changes.close", cause);
      })
      .finally(() => {
        opened[Symbol.dispose]();
      });
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(retry);
    events?.close();
    if (handle !== undefined) release(handle);
  };
  const connect = (opened: ComputerFileChangesHandle) => {
    if (stopped) return;
    const source = new EventSource(
      "https://computer-files.fungi.invalid/events",
      {
        fetch: async (url, init) => {
          const response = await opened.fetch(new Request(url, init));
          if (!response.ok) {
            if (response.status === 429 && !busyRetried) {
              // Busy: this caller's earlier waits still hold its slots.
              // Ask once more after they have ended.
              busyRetried = true;
              source.close();
              retry = setTimeout(() => {
                connect(opened);
              }, computerFilesBusyRetryMs);
            } else {
              // No stream here (an older host) or a refusal: stop retrying.
              stop();
            }
            throw new AppError("Computer file changes are unavailable", {
              code: "CAPABILITY_DENIED",
              retryable: false,
            });
          }
          return response;
        },
      },
    );
    events = source;
    source.addEventListener("revision", (event) => {
      const decoded = Schema.decodeUnknownOption(
        Schema.fromJsonString(computerFileRevisionSchema),
      )(event.data);
      if (Option.isNone(decoded)) return;
      const { revision } = decoded.value;
      if (seen !== undefined && revision !== seen) changed();
      seen = revision;
    });
  };
  // Reach the handle inside the promise: a host that refuses it then reports
  // like a refused stream, and never throws into the caller (a React effect).
  void Promise.resolve()
    .then(() => {
      const list = capabilities.require(computerList);
      return list.changes === undefined ? undefined : list.changes();
    })
    .then((opened) => {
      // A host with no change stream: the caller's re-read on focus stands in.
      if (opened === undefined) return;
      // Stopped while the stream was opening: release it unused.
      if (stopped) {
        release(opened);
        return;
      }
      handle = opened;
      connect(opened);
    })
    .catch((cause: unknown) => {
      // A host that offers no change stream refuses it, which the reporter
      // keeps quiet; the caller's re-read on focus stands in.
      reportCatchFailure("computer.changes.open", cause);
    });
  return stop;
}

export const computerRuntimeStateSchema = /* @__PURE__ */ Schema.Union([
  /* @__PURE__ */ Schema.Struct({
    state: /* @__PURE__ */ Schema.Literal("running"),
    // What it could not save, so far; lost when it stops.
    unsavedFiles: /* @__PURE__ */ Schema.optionalKey(
      /* @__PURE__ */ Schema.Struct({
        paths: /* @__PURE__ */ Schema.Array(Schema.String),
        total: Schema.Number,
        failed: /* @__PURE__ */ Schema.optionalKey(Schema.Number),
      }),
    ),
  }),
  /* @__PURE__ */ Schema.Struct({
    state: /* @__PURE__ */ Schema.Literal("starting"),
  }),
  /* @__PURE__ */ Schema.Struct({
    state: /* @__PURE__ */ Schema.Literal("sleeping"),
    reason: /* @__PURE__ */ Schema.optionalKey(
      /* @__PURE__ */ Schema.String.pipe(
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMinLength(1)),
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(1_024)),
      ),
    ),
  }),
  // An owed start ended without running; start again. `reason` says why;
  // a Hub from before it sends `start_failed` alone.
  /* @__PURE__ */ Schema.Struct({
    state: /* @__PURE__ */ Schema.Literal("start_failed"),
    reason: /* @__PURE__ */ Schema.optionalKey(
      /* @__PURE__ */ Schema.String.pipe(
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMinLength(1)),
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(1_024)),
      ),
    ),
  }),
  /* @__PURE__ */ Schema.Struct({
    state: /* @__PURE__ */ Schema.Literal("queued"),
    position: /* @__PURE__ */ Schema.Number.pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
      /* @__PURE__ */ Schema.check(Schema.isGreaterThan(0)),
    ),
  }),
]);
export type ComputerRuntimeState = Schema.Schema.Type<
  typeof computerRuntimeStateSchema
>;

export const computerInternetAccessSchema = /* @__PURE__ */ Schema.Struct({
  enabled: Schema.Boolean,
  effective: Schema.Boolean,
  blockedBy: /* @__PURE__ */ Schema.NullOr(
    /* @__PURE__ */ Schema.Literals(["team", "global"]),
  ),
});
export type ComputerInternetAccess = Schema.Schema.Type<
  typeof computerInternetAccessSchema
>;

const computerUsageNumber = /* @__PURE__ */ Schema.Number.pipe(
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
  /* @__PURE__ */ Schema.check(
    /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
  ),
);
const computerUsagePeriodSchema = /* @__PURE__ */ Schema.Struct({
  since: computerUsageNumber,
  until: computerUsageNumber,
  awakeMs: computerUsageNumber,
  amountCoefficient: computerUsageNumber,
  recordedThrough: /* @__PURE__ */ Schema.NullOr(computerUsageNumber),
});
/** Recorded usage, not an estimate; self-hosted runtimes are not billed by Fungi. */
export const computerUsageSchema = /* @__PURE__ */ Schema.Union([
  /* @__PURE__ */ Schema.Struct({
    kind: /* @__PURE__ */ Schema.Literal("recorded"),
    today: computerUsagePeriodSchema,
    month: computerUsagePeriodSchema,
  }),
  /* @__PURE__ */ Schema.Struct({
    kind: /* @__PURE__ */ Schema.Literal("unmetered"),
  }),
]);
export type ComputerUsage = Schema.Schema.Type<typeof computerUsageSchema>;
const computerSizeFactsSchema = /* @__PURE__ */ Schema.Struct({
  id: /* @__PURE__ */ Schema.Literals([
    "small",
    "default",
    "large",
    "standard-4",
  ]),
  vcpus: computerUsageNumber,
  memoryGib: computerUsageNumber,
});
const computerHourlyRateSchema = /* @__PURE__ */ Schema.Struct({
  kind: /* @__PURE__ */ Schema.Literals([
    "on-box-vm",
    "platform-container",
    "local",
  ]),
  hourlyCoefficient: computerUsageNumber,
});

export const computerInstrumentSnapshotSchema = /* @__PURE__ */ Schema.Struct({
  computerId: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  size: /* @__PURE__ */ Schema.NullOr(computerSizeFactsSchema),
  rates: /* @__PURE__ */ Schema.Array(computerHourlyRateSchema),
  runtime: computerRuntimeStateSchema,
  backends: /* @__PURE__ */ Schema.Array(
    /* @__PURE__ */ Schema.Struct({
      id: Schema.NonEmptyString,
      kind: /* @__PURE__ */ Schema.Literals([
        "platform-container",
        "on-box-vm",
        "local",
      ]),
      status: /* @__PURE__ */ Schema.Literals([
        "ready",
        "queued",
        "online",
        "offline",
      ]),
      queuePosition: /* @__PURE__ */ Schema.NullOr(
        /* @__PURE__ */ Schema.Number.pipe(
          /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
          /* @__PURE__ */ Schema.check(Schema.isGreaterThan(0)),
        ),
      ),
      hostId: /* @__PURE__ */ Schema.NullOr(Schema.String),
      hostLabel: /* @__PURE__ */ Schema.NullOr(Schema.String),
      folderLabel: /* @__PURE__ */ Schema.NullOr(Schema.String),
      detachable: Schema.Boolean,
    }),
  ),
  internet: /* @__PURE__ */ Schema.NullOr(computerInternetAccessSchema),
});
export type ComputerInstrumentSnapshot = Schema.Schema.Type<
  typeof computerInstrumentSnapshotSchema
>;

export const computerInstrumentRead: CapabilityContract<{
  read(): Promise<ComputerInstrumentSnapshot>;
  usage(): Promise<ComputerUsage>;
}> = /* @__PURE__ */ defineCapability(
  "computer.instrument.read",
  2,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      usage: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerUsageSchema)(value),
            ),
        ),
      ),
      read: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerInstrumentSnapshotSchema)(value),
            ),
        ),
      ),
    }),
  ),
);

export const computerInstrumentControl: CapabilityContract<{
  start(): Promise<ComputerRuntimeState>;
  stop(): Promise<ComputerRuntimeState>;
  setInternetAccess(enabled: boolean): Promise<ComputerInternetAccess>;
  detachLocal(backendId: string): Promise<{ detached: boolean }>;
}> = /* @__PURE__ */ defineCapability(
  "computer.instrument.control",
  2,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      stop: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerRuntimeStateSchema)(value),
            ),
        ),
      ),
      start: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerRuntimeStateSchema)(value),
            ),
        ),
      ),
      setInternetAccess: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerInternetAccessSchema)(value),
            ),
        ),
      ),
      detachLocal: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(
                /* @__PURE__ */ Schema.Struct({ detached: Schema.Boolean }),
              )(value),
            ),
        ),
      ),
    }),
  ),
);

/**
 * Create a Computer for the Team, as the signed-in member. A host registers
 * this only for a member its own admission lets create Computers, so an App
 * that finds it absent shows no New Computer control. A refusal is data
 * naming its cause, never a thrown host message.
 */
export const computerFleetCreate: CapabilityContract<{
  offers(): Promise<readonly ComputerSizeHostOffer[]>;
  create(input: ComputerCreateInput): Promise<ComputerCreateOutcome>;
  /** Hosts that bill say when the Team cannot pay; others answer null. */
  creditNeeded?(): Promise<ComputerCreditNeed | null>;
}> = /* @__PURE__ */ defineCapability(
  "computer.fleet.create",
  1,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema(
      {
        offers: rpcMethod(
          rpcDataSchema(z.array(computerSizeOfferSchema).max(8)),
        ),
        create: rpcMethod(rpcDataSchema(computerCreateOutcomeSchema)),
        creditNeeded: rpcMethod(
          rpcDataSchema(computerCreditNeedSchema.nullable()),
        ).optional(),
      },
      // Released hosts predate it.
      ["creditNeeded"],
    ),
  ),
);

/** The sizes this host offers, with their hourly prices where it bills. */
export async function readComputerSizeOffers(
  capabilities: CapabilityDirectory,
): Promise<readonly ComputerSizeHostOffer[]> {
  return capabilities.require(computerFleetCreate).offers();
}

/** What stops the Team paying for a Computer, or null when nothing known does. */
export async function readComputerCreditNeed(
  capabilities: CapabilityDirectory,
): Promise<ComputerCreditNeed | null> {
  return (
    (await capabilities.require(computerFleetCreate).creditNeeded?.()) ?? null
  );
}

/** Create a Computer through the host's own admission; see {@link computerFleetCreate}. */
export async function createFleetComputer(
  capabilities: CapabilityDirectory,
  input: ComputerCreateInput,
): Promise<ComputerCreateOutcome> {
  return capabilities.require(computerFleetCreate).create(input);
}

export async function readComputerInstrument(
  capabilities: CapabilityDirectory,
): Promise<ComputerInstrumentSnapshot> {
  return Schema.decodeUnknownSync(computerInstrumentSnapshotSchema)(
    await restoringAppError(() =>
      capabilities.require(computerInstrumentRead).read(),
    ),
  );
}

export async function startInstrumentComputer(
  capabilities: CapabilityDirectory,
): Promise<ComputerRuntimeState> {
  return Schema.decodeUnknownSync(computerRuntimeStateSchema)(
    await restoringAppError(() =>
      capabilities.require(computerInstrumentControl).start(),
    ),
  );
}

export async function readComputerUsage(
  capabilities: CapabilityDirectory,
): Promise<ComputerUsage> {
  return Schema.decodeUnknownSync(computerUsageSchema)(
    await restoringAppError(() =>
      capabilities.require(computerInstrumentRead).usage(),
    ),
  );
}
export async function stopInstrumentComputer(
  capabilities: CapabilityDirectory,
): Promise<ComputerRuntimeState> {
  return Schema.decodeUnknownSync(computerRuntimeStateSchema)(
    await restoringAppError(() =>
      capabilities.require(computerInstrumentControl).stop(),
    ),
  );
}

export async function setInstrumentInternetAccess(
  capabilities: CapabilityDirectory,
  enabled: boolean,
): Promise<ComputerInternetAccess> {
  return Schema.decodeUnknownSync(computerInternetAccessSchema)(
    await restoringAppError(() =>
      capabilities
        .require(computerInstrumentControl)
        .setInternetAccess(enabled),
    ),
  );
}

export async function detachInstrumentLocalBackend(
  capabilities: CapabilityDirectory,
  backendId: string,
): Promise<{ detached: boolean }> {
  return Schema.decodeUnknownSync(
    /* @__PURE__ */ Schema.Struct({ detached: Schema.Boolean }),
  )(
    await restoringAppError(() =>
      capabilities.require(computerInstrumentControl).detachLocal(backendId),
    ),
  );
}

export const computerPortsSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    ports: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Struct({
        port: /* @__PURE__ */ Schema.Number.pipe(
          /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
          /* @__PURE__ */ Schema.check(
            Schema.isBetween({ minimum: 1, maximum: 65_535 }),
          ),
        ),
        previewUrl: Schema.NonEmptyString,
        /** Host-selected display mode; this metadata does not grant preview access. */
        openMode: /* @__PURE__ */ Schema.Literals(["inline", "external-only"]),
      }),
    ).pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(64)),
    ),
  }))();

export type ComputerPorts = Schema.Schema.Type<typeof computerPortsSchema>;
/** Operator-only diagnosis; never grants configuration or preview authority. */
export const portPreviewSetupReasonSchema = /* @__PURE__ */ Schema.Literals([
  "owner_origin_missing",
  "owner_origin_invalid",
  "preview_domain_missing",
  "preview_domain_invalid",
  "preview_origin_retired",
  "same_site",
  "owner_site_invalid",
  "preview_site_invalid",
]);
export type PortPreviewSetupReason = Schema.Schema.Type<
  typeof portPreviewSetupReasonSchema
>;

export const computerPortsResultSchema = /* @__PURE__ */ Schema.Union([
  computerPortsSchema,
  /* @__PURE__ */ Schema.Struct({
    error: /* @__PURE__ */ Schema.Literal("port_previews_not_configured"),
    /** Setup action offered only by a host that admits this caller as its owner.
     * Display metadata; it never grants configuration or preview authority. */
    setup: /* @__PURE__ */ Schema.optional(portPreviewSetupReasonSchema),
  }),
]);
export type ComputerPortsResult = Schema.Schema.Type<
  typeof computerPortsResultSchema
>;

export type ComputerPortExposure = Readonly<{
  port: number;
  exposed: boolean;
}>;
export type ComputerPortRemoval = Readonly<{ port: number; removed: boolean }>;

export const computerPortExposureSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    port: Schema.Number.annotate({
      message: "Use a port from 1 to 65535.",
    }).check(
      /* @__PURE__ */ Schema.isInt({ message: "Use a port from 1 to 65535." }),
      Schema.isBetween(
        { minimum: 1, maximum: 65_535 },
        { message: "Use a port from 1 to 65535." },
      ),
    ),
    exposed: Schema.Boolean,
  }))();

export const computerPortRemovalSchema = /* @__PURE__ */ Schema.Struct({
  port: /* @__PURE__ */ Schema.Number.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
    /* @__PURE__ */ Schema.check(
      Schema.isBetween({ minimum: 1, maximum: 65_535 }),
    ),
  ),
  removed: Schema.Boolean,
});

/** The selected Computer's admitted preview URLs and port mutations. */
export const computerPorts: CapabilityContract<{
  list(): Promise<ComputerPortsResult>;
  expose(port: number): Promise<ComputerPortExposure>;
  unexpose(port: number): Promise<ComputerPortRemoval>;
}> = /* @__PURE__ */ defineCapability(
  "computer.ports",
  2,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      list: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerPortsResultSchema)(value),
            ),
        ),
      ),
      expose: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerPortExposureSchema)(value),
            ),
        ),
      ),
      unexpose: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerPortRemovalSchema)(value),
            ),
        ),
      ),
    }),
  ),
);

/** Decode exposed ports at the SDK boundary. */
export async function listComputerPorts(
  capabilities: CapabilityDirectory,
): Promise<ComputerPortsResult> {
  const result = Schema.decodeUnknownSync(computerPortsResultSchema)(
    await capabilities.require(computerPorts).list(),
  );
  if ("error" in result) return result;
  for (const { previewUrl } of result.ports) {
    const url = new URL(previewUrl);
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("Computer preview URL is invalid");
  }
  return result;
}

/** Expose one port on the selected Computer under its App admission. */
export async function exposeComputerPort(
  capabilities: CapabilityDirectory,
  port: number,
): Promise<ComputerPortExposure> {
  return Schema.decodeUnknownSync(computerPortExposureSchema)(
    await capabilities.require(computerPorts).expose(port),
  );
}

/** Remove one exposed port from the selected Computer. */
export async function unexposeComputerPort(
  capabilities: CapabilityDirectory,
  port: number,
): Promise<ComputerPortRemoval> {
  return Schema.decodeUnknownSync(computerPortRemovalSchema)(
    await capabilities.require(computerPorts).unexpose(port),
  );
}

/**
 * `synced`: the exact observation that recorded this exit also confirmed
 * computerd's post-command pull landed. `pending`: that observation saw
 * the pull fail, or gave up waiting for it. `unknown`: this exit was
 * recorded with no pull evidence at all.
 */
export const computerProcessSyncSchema = /* @__PURE__ */ Schema.Literals([
  "synced",
  "pending",
  "unknown",
]);

/** A process owned by the selected Computer's durable process inventory. */
export const computerProcessSchema = /* @__PURE__ */ Schema.Struct({
  port: /* @__PURE__ */ Schema.NullOr(computerPortExposureSchema.fields.port),
  id: Schema.NonEmptyString,
  command: Schema.NonEmptyString,
  cwd: /* @__PURE__ */ Schema.NullOr(Schema.String),
  startedAt: /* @__PURE__ */ Schema.Number.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
    /* @__PURE__ */ Schema.check(
      /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
    ),
  ),
  state: /* @__PURE__ */ Schema.Literals(["running", "exited", "uncertain"]),
  exitCode: /* @__PURE__ */ Schema.NullOr(
    /* @__PURE__ */ Schema.Number.pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
    ),
  ),
  sync: computerProcessSyncSchema,
  endedAt: /* @__PURE__ */ Schema.NullOr(
    /* @__PURE__ */ Schema.Number.pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
      /* @__PURE__ */ Schema.check(
        /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
      ),
    ),
  ),
  /** "idle-sleep": the Computer slept after sitting idle and the command stopped with it. */
  endedReason: /* @__PURE__ */ Schema.NullOr(
    /* @__PURE__ */ Schema.Literal("idle-sleep"),
  ),
});

export const computerProcessesSchema = /* @__PURE__ */ Schema.Struct({
  processes: /* @__PURE__ */ Schema.Array(computerProcessSchema),
});
export const computerProcessKillSchema = /* @__PURE__ */ Schema.Struct({
  process: computerProcessSchema,
  signalled: Schema.Boolean,
});

/** The last output lines a process wrote, with its record for state and exit code. */
export const computerProcessLogsSchema = /* @__PURE__ */ Schema.Struct({
  process: computerProcessSchema,
  /** Most recent stdout and stderr lines, oldest first. */
  lines: /* @__PURE__ */ Schema.Array(
    /* @__PURE__ */ Schema.String.pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(2_000)),
    ),
  ).pipe(/* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(200))),
  /** Older output was dropped to stay within the retained bound. */
  truncated: Schema.Boolean,
});

export type ComputerProcess = Schema.Schema.Type<typeof computerProcessSchema>;
export type ComputerProcessLogs = Schema.Schema.Type<
  typeof computerProcessLogsSchema
>;
export type ComputerProcessSync = Schema.Schema.Type<
  typeof computerProcessSyncSchema
>;
export type ComputerProcesses = Schema.Schema.Type<
  typeof computerProcessesSchema
>;

/** Stable UI request identity is distinct from the host-only native scope. */
export const computerProcessStartSchema = /* @__PURE__ */ Schema.Struct({
  requestId: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(256)),
  ),
  command: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(16 * 1024)),
  ),
  cwd: /* @__PURE__ */ Schema.optionalKey(Schema.String),
  port: /* @__PURE__ */ Schema.optionalKey(
    computerPortExposureSchema.fields.port,
  ),
});
export type ComputerProcessStart = Schema.Schema.Type<
  typeof computerProcessStartSchema
>;

/** Read the authoritative process inventory from the selected Computer. */
export const computerProcesses: CapabilityContract<{
  start(input: ComputerProcessStart): Promise<ComputerProcess>;
  list(): Promise<ComputerProcesses>;
  kill(
    id: string,
  ): Promise<Schema.Schema.Type<typeof computerProcessKillSchema>>;
  /** The retained last output lines (at most 200) and exit state of one process. */
  logs(id: string, lines?: number): Promise<ComputerProcessLogs>;
}> = /* @__PURE__ */ defineCapability(
  "computer.processes",
  1,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      start: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerProcessSchema)(value),
            ),
        ),
      ),
      list: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerProcessesSchema)(value),
            ),
        ),
      ),
      kill: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerProcessKillSchema)(value),
            ),
        ),
      ),
      logs: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerProcessLogsSchema)(value),
            ),
        ),
      ),
    }),
  ),
);

/** Decode the Computer owner's process inventory at the App boundary. */
export async function listComputerProcesses(
  capabilities: CapabilityDirectory,
): Promise<ComputerProcesses> {
  return Schema.decodeUnknownSync(computerProcessesSchema)(
    await capabilities.require(computerProcesses).list(),
  );
}

/**
 * Why a Computer request or readout (processes, ports) did not succeed, with
 * the cause and the fix the window can offer. `no-runtime`: nothing is
 * running to answer, so the fix is setup. `not-granted`: the App lacks the
 * right, so the fix is a grant. `failed`: the request itself failed; retry.
 */
export type ComputerRefusal = Readonly<{
  reason: "no-runtime" | "not-granted" | "failed";
  /** One plain sentence naming the cause; never raw diagnostics. */
  message: string;
  action: "setup" | "grant" | "retry";
}>;

/** A typed App error whose Computer host stated its own sentence. */
const computerStatedFailureSchema = /* @__PURE__ */ Schema.Struct({
  name: /* @__PURE__ */ Schema.Literal("AppError"),
  reason: /* @__PURE__ */ Schema.Literal("computer_refused"),
  detail: /* @__PURE__ */ Schema.optional(Schema.String),
});

/** A Computer refusal an App method returned as its value. */
const computerRefusalValue = /* @__PURE__ */ Schema.Struct({
  error: /* @__PURE__ */ Schema.Literals(appComputerRefusalCodeSchema.options),
  ref: /* @__PURE__ */ Schema.optional(Schema.String),
});

/**
 * Classify a Computer refusal: a refusal value an App method returned
 * (`{ error: "capacity" }`), or a thrown SDK-decoded error. The words for a
 * refusal value come from {@link computerRefusalMessage}, their one table.
 */
export function describeComputerRefusal(cause: unknown): ComputerRefusal {
  const refused = Schema.decodeUnknownOption(computerRefusalValue)(cause);
  if (Option.isSome(refused)) {
    const { error, ref } = refused.value;
    const message = computerRefusalMessage(error, ref);
    return error === "not_granted" ||
      error === "revoked" ||
      error === "grantor_lost_authority"
      ? { reason: "not-granted", message, action: "grant" }
      : { reason: "failed", message, action: "retry" };
  }
  const stated = Schema.decodeUnknownOption(computerStatedFailureSchema)(cause);
  if (
    Option.isSome(stated) &&
    stated.value.detail !== undefined &&
    stated.value.detail.trim() !== ""
  )
    return {
      reason: "failed",
      message: stated.value.detail.slice(0, computerDetailMax),
      action: "retry",
    };
  const described = describeAppError(cause, {
    HOST_FAILURE: {
      title: "Computer not answering",
      message: computerUnreachableMessage,
    },
  });
  if (described.action === "setup")
    return {
      reason: "no-runtime",
      message: "No Computer is running to answer this yet.",
      action: "setup",
    };
  if (described.action === "grant")
    return {
      reason: "not-granted",
      message: "This App needs permission to see this Computer.",
      action: "grant",
    };
  return { reason: "failed", message: described.message, action: "retry" };
}

/** Read the retained output tail and exit state of one Computer process. */
export async function readComputerProcessLogs(
  capabilities: CapabilityDirectory,
  id: string,
  lines?: number,
): Promise<ComputerProcessLogs> {
  return Schema.decodeUnknownSync(computerProcessLogsSchema)(
    await capabilities.require(computerProcesses).logs(id, lines),
  );
}

/** Stop one process owned by the selected Computer. */
export async function killComputerProcess(
  capabilities: CapabilityDirectory,
  id: string,
) {
  return Schema.decodeUnknownSync(computerProcessKillSchema)(
    await capabilities.require(computerProcesses).kill(id),
  );
}

/** Optional raster preview; omission reads the original bytes. */
export const computerImageResizeSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({
    width: z.number().optional(),
    quality: z.number().optional(),
    format: z.enum(["jpeg", "png", "webp"]).optional(),
  }),
);
/** Requested raster preview dimensions and encoding. */
export type ComputerImageResize = z.infer<typeof computerImageResizeSchema>;

/**
 * A showing read of a picture permits a marked saved version; omission waits.
 * Display bytes are for showing only: never write them back, marked or not.
 */
export const computerReadFileInputSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({
    path: z.string(),
    resize: computerImageResizeSchema.optional(),
    purpose: z.literal("display").optional(),
  }),
);
export type ComputerReadFileInput = z.infer<typeof computerReadFileInputSchema>;

export const computerReadFile: CapabilityContract<{
  open(input: ComputerReadFileInput): Promise<AppFileRead>;
}> = /* @__PURE__ */ defineCapability(
  "computer.readFile",
  1,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      open: rpcMethod(
        rpcHandleSchema({
          response: rpcMethod(z.instanceof(Response)),
          close: rpcVoid,
        }),
      ),
    }),
  ),
);

/** Read native file bytes. Oversized, busy or timed-out previews fall back once to the bounded original. */
export async function readComputerFile(
  capabilities: CapabilityDirectory,
  input: Pick<ComputerReadFileInput, "path" | "purpose">,
  options: {
    signal?: AbortSignal;
    resize?: ComputerImageResize;
    /** Told when the Computer could not be asked and these bytes are its last saved copy. */
    onSavedCopy?: () => void;
    /** Told when the host has answered, before the bytes are received. */
    onAnswer?: () => void;
    /** Received byte chunks, not headers; observing progress adds no time policy. */
    onBytes?: (bytes: number) => void;
  },
): Promise<File> {
  const read = async (resize: ComputerImageResize | undefined) =>
    readAppFile(
      await restoringAppError(() =>
        capabilities
          .require(computerReadFile)
          .open(resize === undefined ? input : { ...input, resize }),
      ),
      {
        ...options,
        name: input.path.split("/").at(-1) ?? "file",
        // A showing read tells the person why; other callers are unchanged.
        ...(input.purpose === "display" && {
          refusal: (response: Response) =>
            readComputerFailure(response, "file"),
        }),
      },
    );
  try {
    return await read(options.resize);
  } catch (cause) {
    if (
      options.resize === undefined ||
      !(
        (cause instanceof AppError &&
          (cause.code === "FILE_TOO_LARGE" ||
            cause.code === "COMPUTER_BUSY" ||
            cause.code === "COMPUTER_REFUSED" ||
            cause.code === "HOST_FAILURE")) ||
        (cause instanceof DOMException && cause.name === "TimeoutError")
      )
    )
      throw cause;
    options.signal?.throwIfAborted();
    // Original reads bypass the preview service; a failed fallback propagates.
    return await read(undefined);
  }
}

/** Decode listing data at the SDK boundary, before the App consumes it. */
export async function listComputerFiles(
  capabilities: CapabilityDirectory,
  input: { path: string; limit: number; offset: number },
): Promise<ComputerListing> {
  return Schema.decodeUnknownSync(computerListingSchema)(
    await restoringAppError(() =>
      capabilities.require(computerList).list(input),
    ),
  );
}

export const computerWriteFile: CapabilityContract<{
  open(input: { path: string }): Promise<AppFileWrite>;
  /**
   * Open a write that commits only if nothing is at the path. It is its own
   * method, so a host from before it fails the call instead of replacing.
   */
  create?(input: { path: string }): Promise<AppFileWrite>;
  mkdir(input: { path: string }): Promise<void>;
  replace(
    input: ComputerFileReplacementInput,
  ): Promise<ComputerFileReplacementOutcome>;
}> = /* @__PURE__ */ defineCapability(
  "computer.writeFile",
  3,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      open: rpcMethod(rpcHandleSchema({ write: rpcVoid, close: rpcVoid })),
      create: rpcMethod(
        rpcHandleSchema({ write: rpcVoid, close: rpcVoid }),
      ).optional(),
      mkdir: rpcVoid,
      replace: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(computerFileReplacementOutcomeSchema)(
                value,
              ),
            ),
        ),
      ),
    }),
  ),
);

export type ComputerFileReplacementInput = Readonly<{
  path: string;
  expectedContent: string;
  content: string;
}>;

const computerFileReplacementOutcomeSchema = /* @__PURE__ */ Schema.Union([
  /* @__PURE__ */ Schema.Struct({
    kind: /* @__PURE__ */ Schema.Literal("replaced"),
    path: Schema.NonEmptyString,
    bytes: /* @__PURE__ */ Schema.Number.pipe(
      /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
      /* @__PURE__ */ Schema.check(
        /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
      ),
    ),
  }),
  /* @__PURE__ */ Schema.Struct({
    kind: /* @__PURE__ */ Schema.Literal("conflict"),
  }),
]);
export type ComputerFileReplacementOutcome = Schema.Schema.Type<
  typeof computerFileReplacementOutcomeSchema
>;

export async function replaceComputerFileIfUnchanged(
  capabilities: CapabilityDirectory,
  input: ComputerFileReplacementInput,
  options: { signal?: AbortSignal },
): Promise<Readonly<{ path: string; bytes: number }>> {
  options.signal?.throwIfAborted();
  const result = await restoringAppError(() =>
    capabilities.require(computerWriteFile).replace(input),
  );
  if (result.kind === "conflict")
    throw new AppError("Computer file changed since it was opened", {
      code: "CONFLICT",
      retryable: false,
    });
  return { path: result.path, bytes: result.bytes };
}

export type ComputerTerminalSize = Readonly<{ cols: number; rows: number }>;

/** Display facts supplied by the admitted Computer, separate from shell bytes. */
export const computerTerminalInformationSchema = /* @__PURE__ */ Schema.Struct({
  computerName: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(256)),
  ),
  teamName: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(256)),
  ),
  modelDoor: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(256)),
  ),
  uptimeSeconds: /* @__PURE__ */ Schema.Number.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
    /* @__PURE__ */ Schema.check(
      /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
    ),
  ),
  version: /* @__PURE__ */ Schema.NonEmptyString.pipe(
    /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(64)),
  ),
  /**
   * Present when this is a shell someone had already typed in, returned to
   * after a reload or in a new window. `running`: a job in it is still going.
   */
  resumed: /* @__PURE__ */ Schema.optionalKey(
    /* @__PURE__ */ Schema.Struct({ running: Schema.Boolean }),
  ),
});
export type ComputerTerminalInformation = Schema.Schema.Type<
  typeof computerTerminalInformationSchema
>;

/** The host keeps the PTY socket and exposes only its two flow-controlled streams. */
export type AppComputerTerminal = Disposable & {
  information(): Promise<ComputerTerminalInformation>;
  output(): Promise<ReadableStream<Uint8Array>>;
  input(): Promise<WritableStream<Uint8Array>>;
  resize(size: ComputerTerminalSize): Promise<void>;
  close(): Promise<void>;
};

export type ComputerTerminal = Readonly<{
  information: ComputerTerminalInformation;
  output: ReadableStream<Uint8Array>;
  input: WritableStream<Uint8Array>;
  resize(size: ComputerTerminalSize): Promise<void>;
  close(): Promise<void>;
}>;

export const computerTerminal: CapabilityContract<{
  /** A stable pane key resumes its shell within this App window and Computer. */
  open(
    size: ComputerTerminalSize,
    session?: string,
  ): Promise<AppComputerTerminal>;
}> = /* @__PURE__ */ defineCapability(
  "computer.terminal",
  2,
  /* @__PURE__ */ z.lazy(() =>
    rpcHandleSchema({
      open: rpcMethod(
        rpcHandleSchema({
          information: rpcMethod(
            rpcDataSchema(
              z
                .unknown()
                .transform((value) =>
                  Schema.decodeUnknownSync(computerTerminalInformationSchema)(
                    value,
                  ),
                ),
            ),
          ),
          output: rpcMethod(
            z.instanceof(ReadableStream).transform((stream) =>
              stream.pipeThrough(
                new TransformStream<unknown, Uint8Array>({
                  transform(chunk, controller) {
                    controller.enqueue(z.instanceof(Uint8Array).parse(chunk));
                  },
                }),
              ),
            ),
          ),
          input: rpcMethod(z.instanceof(WritableStream)),
          resize: rpcVoid,
          close: rpcVoid,
        }),
      ),
    }),
  ),
);

/** The host can end the output with an error too; restore it like a call's. */
function restoredOutput(
  output: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const reader = output.getReader();
  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        const next = await restoringAppError(() => reader.read());
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel: (reason) => reader.cancel(reason),
    },
    // Read the host only when the page asks, as with the host's own stream.
    { highWaterMark: 0 },
  );
}

/** Open one host-owned terminal and bind its lifetime to the mounted App. */
export async function openComputerTerminal(
  capabilities: CapabilityDirectory,
  size: ComputerTerminalSize,
  options: { signal?: AbortSignal; session?: string } = {},
): Promise<ComputerTerminal> {
  options.signal?.throwIfAborted();
  const terminal = await restoringAppError(() =>
    capabilities.require(computerTerminal).open(size, options.session),
  );
  let closing: Promise<void> | undefined;
  const close = () => {
    if (closing !== undefined) return closing;
    options.signal?.removeEventListener("abort", abort);
    closing = Promise.resolve().then(async () => {
      try {
        await terminal.close();
      } finally {
        terminal[Symbol.dispose]();
      }
    });
    return closing;
  };
  const abort = () => {
    void close().catch((cause: unknown) => {
      reportCatchFailure("computer.terminal.abort-close", cause);
    });
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    const [output, input, information] = await restoringAppError(() =>
      Promise.all([
        terminal.output(),
        terminal.input(),
        terminal.information(),
      ]),
    );
    options.signal?.throwIfAborted();
    const outputStream = restoredOutput(output);
    const inputStream: WritableStream<Uint8Array> = input;
    return {
      information: Schema.decodeUnknownSync(computerTerminalInformationSchema)(
        information,
      ),
      output: outputStream,
      input: inputStream,
      resize: async (nextSize) => {
        options.signal?.throwIfAborted();
        if (closing !== undefined)
          throw new Error("Computer terminal is closed");
        await terminal.resize(nextSize);
      },
      close,
    };
  } catch (error) {
    await close().catch((cause: unknown) => {
      reportCatchFailure("computer.terminal.open-cleanup", cause);
    });
    throw error;
  }
}

/** Native file stream crosses RPC; neither File subclass nor an editable URL crosses. */
export async function writeComputerFile(
  capabilities: CapabilityDirectory,
  input: { path: string; content: Blob },
  options: { signal?: AbortSignal },
): Promise<void> {
  await restoringAppError(async () => {
    await writeAppFile(
      await capabilities.require(computerWriteFile).open({ path: input.path }),
      input.content,
      options,
    );
  });
}

/** Create one folder on the Computer. */
export async function createComputerFolder(
  capabilities: CapabilityDirectory,
  input: { path: string },
): Promise<void> {
  await restoringAppError(() =>
    capabilities.require(computerWriteFile).mkdir(input),
  );
}

/**
 * The name an uploaded file is stored under. macOS puts a narrow no-break space
 * before AM/PM in screenshot names; typed back as an ordinary space, the file is
 * not found. Every odd space becomes one ordinary space.
 */
export function normalizeUploadFilename(name: string): string {
  return name.replace(/\s+/gu, " ").trim();
}

/**
 * Write a new file, and only a new one: the Computer checks the path as it
 * commits. `exists` means something has that name; it was kept and nothing
 * was written.
 */
export async function createComputerFile(
  capabilities: CapabilityDirectory,
  input: { path: string; content: Blob },
  options: { signal?: AbortSignal },
): Promise<"created" | "exists"> {
  const writer = capabilities.require(computerWriteFile);
  try {
    await restoringAppError(async () => {
      if (writer.create === undefined)
        throw new AppError("This host cannot create a file without replacing", {
          code: "HOST_UNSUPPORTED",
          retryable: false,
        });
      await writeAppFile(
        await writer.create({ path: input.path }),
        input.content,
        options,
      );
    });
    return "created";
  } catch (cause) {
    if (cause instanceof AppError && cause.code === "FILE_EXISTS")
      return "exists";
    throw cause;
  }
}

/**
 * What the Hub's Computer door says with a 5xx: a code, and for a Computer on
 * its way up a typed `state` and queue `position`. Any code this does not
 * name decodes too and falls through to the App backend refusal reader.
 */
const computerRefusalBodySchema = /* @__PURE__ */ Schema.fromJsonString(
  /* @__PURE__ */ Schema.Struct({
    error: Schema.String,
    state: /* @__PURE__ */ Schema.optional(
      /* @__PURE__ */ Schema.Literals(["starting", "queued"]),
    ),
    position: /* @__PURE__ */ Schema.optional(
      /* @__PURE__ */ Schema.Number.pipe(
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
        /* @__PURE__ */ Schema.check(Schema.isGreaterThan(0)),
      ),
    ),
    reason: /* @__PURE__ */ Schema.optional(
      /* @__PURE__ */ Schema.String.pipe(
        /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(500)),
      ),
    ),
  }),
);

/** The longest stated sentence a failure keeps. */
const computerDetailMax = 200;

/** Why an App without `computer.manage` was refused, and what to do about it. */
const manageNotAllowedMessage =
  "This App isn't allowed to manage your Computers. Turn on Manage Computers in the App's permissions. If it isn't listed there, update the App first.";

/** A Stop an App may not force: only the owner can agree to lose the files. */
const filesNotSavedMessage =
  "Some files can't be saved right now, so this Computer is still running. Stop it on the Computers page, which shows which files.";

/** A refusal whose own sentence is what the person reads. */
const statedComputerFailure = (detail: string, retryable: boolean) =>
  new AppError("Computer operation refused", {
    code: "COMPUTER_REFUSED",
    reason: "computer_refused",
    retryable,
    detail: detail.slice(0, computerDetailMax),
  });

/**
 * The typed failure for a Computer's own 5xx refusal, carrying the cause it
 * stated, or null for a code that is not a Computer cause. A bare
 * `unavailable` (no state, no reason) stays a plain retryable host failure:
 * the host did not say why.
 */
function computerUnavailableFailure(
  body: Schema.Schema.Type<typeof computerRefusalBodySchema>,
): AppError | null {
  const { error, reason, state, position } = body;
  const stated = statedComputerFailure;
  switch (error) {
    case "boot_failed":
      return stated(
        reason === undefined || reason === ""
          ? "Your Computer didn't start."
          : `Your Computer didn't start: ${reason.replace(/\.+$/u, "")}.`,
        false,
      );
    case "capacity":
      return stated(reason ?? computerRefusalMessage("capacity"), false);
    case "no_backend":
      return stated(
        "This Computer has no machine to run commands on. Its files are still available.",
        false,
      );
    // A Stop the host could not finish: its closed 503 cause.
    case "computer_unresponsive":
      return new AppError("Computer not answering", {
        code: "COMPUTER_UNRESPONSIVE",
        retryable: true,
      });
    case "save_failed":
      return new AppError("Computer Stop did not finish", {
        code: "COMPUTER_SAVE_FAILED",
        retryable: true,
      });
    case "files_not_saved":
      return stated(filesNotSavedMessage, false);
    case "stop_failed":
      return new AppError("Computer Stop did not finish", {
        code: "COMPUTER_STOP_FAILED",
        retryable: true,
      });
    case "backend_unavailable":
      return stated(computerRefusalMessage("backend_unavailable"), true);
    case "unavailable":
      if (state === "queued" && position !== undefined)
        return stated(
          `Your Computer is starting. ${computerQueueNotice(position)}`,
          true,
        );
      if (state !== undefined)
        return stated("Your Computer is starting.", true);
      if (reason === undefined || reason === "")
        return new AppError("Computer operation refused", {
          code: "HOST_FAILURE",
          retryable: true,
        });
      return stated(reason, true);
    default:
      return null;
  }
}

const selectionChangedReason = "selection_changed";

const hostRefusalCodeSchema = z.object({
  error: z.string().regex(/^[a-z][a-z_]{0,63}$/u),
});

/**
 * Decode a Computer host's closed refusal; never display its exception text.
 * `subject` says what a bare `not_found` is about: a file operation's path, or
 * something else the Computer was asked for.
 */
export async function readComputerFailure(
  response: Response,
  subject: "file" | "operation" = "operation",
): Promise<AppError> {
  const retryable = response.status >= 500;
  let code: AppErrorCode = "INVALID_ARGUMENT";
  if (retryable) code = "HOST_FAILURE";
  else if (response.status === 401 || response.status === 403)
    code = "CAPABILITY_DENIED";
  else if (response.status === 413) code = "FILE_TOO_LARGE";
  else if (response.status === 409) code = "COMPUTER_REFUSED";
  if (
    response.status === 413 ||
    !response.headers.get("content-type")?.startsWith("application/json")
  )
    return new AppError("Computer operation refused", { code, retryable });
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    if (retryable) return readAppFailure(response);
    return new AppError("The Computer returned an invalid refusal", {
      code: "PROTOCOL",
      retryable: false,
    });
  }
  if (
    response.status === 409 &&
    Schema.is(
      Schema.Struct({ reason: Schema.Literal(selectionChangedReason) }),
    )(body)
  )
    return readAppFailure(response);
  const refused = z
    .object({ error: z.string(), reason: z.string().optional() })
    .safeParse(body);
  if (retryable) {
    // The Computer door's own 503 states its cause (a typed start state, a
    // boot failure, a Stop that did not finish); decode that first and let an
    // App backend's refusal shape take anything else.
    const stated = Schema.decodeUnknownOption(computerRefusalBodySchema)(
      await response.clone().text(),
    );
    const typed = Option.isSome(stated)
      ? computerUnavailableFailure(stated.value)
      : null;
    if (typed !== null) return typed;
    return readAppFailure(response);
  }
  if (refused.success) {
    const { error } = refused.data;
    if (
      (response.status === 409 && error === "lease_expired") ||
      (response.status === 403 &&
        (error === "suspended" ||
          (subject === "operation" && error === "denied")))
    )
      return appFailureToError({ reason: error, retryable: false });
    if (
      response.status === 400 &&
      refused.data.error === "idempotency_key_required"
    )
      return new AppError(
        "Process start refused: Idempotency-Key is required",
        {
          code: "PROCESS_REQUEST_ID_REQUIRED",
          retryable: false,
        },
      );
    // Self-hosted Oyster names the same refused Stop by the question it asks.
    if (refused.data.error === "unsaved_files")
      return statedComputerFailure(filesNotSavedMessage, false);
    if (refused.data.error === "manage_not_allowed")
      return statedComputerFailure(manageNotAllowedMessage, false);
    if (refused.data.error === "billing_denied") code = "BILLING_ACCESS_DENIED";
    if (refused.data.error === "busy") code = "COMPUTER_BUSY";
    if (refused.data.error === "exists") code = "FILE_EXISTS";
    if (refused.data.error === "not_found" && subject === "file")
      code = "FILE_NOT_FOUND";
    if (refused.data.error === "read_only") code = "FILE_READ_ONLY";
    if (refused.data.error === "storage_full") code = "COMPUTER_STORAGE_FULL";
    if (refused.data.error === "unsynced")
      code = "COMPUTER_MACHINE_UNREACHABLE";
    if (refused.data.error === selectionChangedReason)
      code = appFailureCode(refused.data.error);
    if (
      refused.data.error === "funding_required" ||
      refused.data.error === "unfunded"
    )
      code = "INSUFFICIENT_CREDIT";
    const { reason } = refused.data;
    if (isCreditCause(reason))
      return new AppError(reason, { code, retryable, detail: reason });
  }
  // A 409 that names no known cause says only that the Computer refused, with
  // the host's own code (a short snake_case word) for the log.
  const hostCode = hostRefusalCodeSchema.safeParse(body);
  return new AppError(
    code === "COMPUTER_REFUSED" && hostCode.success
      ? `Computer operation refused (${hostCode.data.error})`
      : "Computer operation refused",
    { code, retryable },
  );
}
