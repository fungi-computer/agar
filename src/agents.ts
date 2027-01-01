import { rpcFetchHandleSchema } from "./internal/rpc-fetch-handle.js";
export {
  FungiAuthorSchema,
  RequestAuthorSchema,
  FungiDelegationReplySchema,
  FungiMessageMetaSchema,
  FungiWorkOriginSchema,
  messageWorkOrigin,
  mayReceiveMemberGuidance,
  mergeWorkMetadata,
  messageAuthor,
  agentLineMeta,
  isAgentLine,
  messageDisplayAuthor,
  messageNotice,
  FungiMessageMediaSchema,
  messageMedia,
  messageWriter,
  messageDelegationReply,
  authorMeta,
  authorKey,
  authorMemberId,
  isChannelParty,
} from "./agent-message-meta.js";
export type {
  FungiAuthor,
  FungiDelegationReply,
  FungiMessageMedia,
  FungiMessageMeta,
  FungiWorkOrigin,
  MessageMetaValue,
  AuthorMeta,
  RequestAuthor,
} from "./agent-message-meta.js";
import * as z from "zod";
import { defineCapability } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as Struct from "effect/Struct";
import {
  avatarEnvelopeSchema,
  laterAvatarSchema,
  seededAvatar,
  type Avatar,
} from "@fungi.computer/sprite/avatar";

import type {
  CapabilityContract,
  CapabilityDirectory,
} from "./capabilities.js";
import { AppError } from "./errors.js";
import { restoringAppError } from "./internal/app-error-restore.js";
import { reportCatchFailure } from "./failure.js";

/**
 * An Agent's display name, the one shape every host accepts from a person or
 * from the Agent itself: trimmed, 1 to 256 characters, with no Unicode control
 * or format characters (Cc and Cf), which covers newlines, bidirectional
 * overrides and zero-width characters that would spoof or hide a name.
 */
export const agentNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine((name) => !/[\p{Cc}\p{Cf}]/u.test(name), {
    message: "An Agent name cannot contain control or invisible characters",
  });

/**
 * Stop all: what stopping an Agent and the Agents it spawned confirmed, one
 * entry per attempted Agent in the order it was stopped (helpers before the
 * Agent that made them). Local and hosted hosts report the same shape.
 */
export const agentStopAllResultSchema = z.strictObject({
  rootAgentId: z.string(),
  agents: z.array(
    z.discriminatedUnion("outcome", [
      z.strictObject({
        agentId: z.string(),
        name: z.string(),
        outcome: z.enum(["stopped", "idle"]),
      }),
      z.strictObject({
        agentId: z.string(),
        name: z.string(),
        outcome: z.literal("failed"),
        reason: z.string(),
      }),
    ]),
  ),
  /**
   * The schedules the stopped Agents owned, paused (never deleted) so none
   * starts a turn after its Agent stopped. A failed pause is named, never
   * hidden. Local pauses the whole tree's schedules together, under one budget,
   * before it stops any turn.
   */
  schedules: z.array(
    z.discriminatedUnion("outcome", [
      z.strictObject({
        agentId: z.string(),
        kind: z.enum(["almanac", "loop"]),
        /** The Almanac schedule id, or the Loop id. */
        scheduleId: z.string(),
        outcome: z.literal("paused"),
      }),
      z.strictObject({
        agentId: z.string(),
        outcome: z.literal("failed"),
        reason: z.string(),
      }),
    ]),
  ),
  /** Agents whose record could not be read, so whether they run is unknown. */
  discoveryFailures: z.array(
    z.strictObject({
      agentId: z.string(),
      reason: z.string(),
    }),
  ),
  /**
   * Helpers in the tree this caller may not manage. They were not stopped,
   * and are counted rather than named so a narrow caller learns no more of
   * the tree than its size.
   */
  notPermitted: z.number().int().nonnegative(),
});

/** The confirmed outcome of one Stop all. */
export type AgentStopAllResult = z.infer<typeof agentStopAllResultSchema>;

const boundedIdentity = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.check(Schema.isMaxLength(256)),
);

/**
 * An Agent's avatar: Sprite's Avatar v1 envelope. Apps check its shape; the
 * host owns the character-catalog refinement when it stores one.
 */
export const appAgentAvatarSchema = Schema.declare(
  (value): value is Avatar => avatarEnvelopeSchema.safeParse(value).success,
  { expected: "an Avatar v1 descriptor" },
);

const sessionOperationSchema = Schema.Literals([
  "agent.read",
  "agent.send",
  "agent.manage",
]);

/**
 * Validates the wire shape of an Agent record: its id, display name, avatar, host,
 * and which session operations (read, send, manage) this App may perform on
 * it. Every Agent has an avatar: the one its owner chose, else Sprite's
 * `seededAvatar(agentId)`. Conversations carry none of their own.
 */
export const appAgentSchema = Schema.Struct({
  agentId: boundedIdentity,
  name: boundedIdentity,
  avatar: appAgentAvatarSchema,
  /**
   * Where conversations live, when the host states it. Omission is unknown,
   * never evidence that this Agent's conversations are hosted here.
   */
  hosting: Schema.optionalKey(Schema.Literals(["hosted", "linked"])),
  sessionOperations: Schema.Array(sessionOperationSchema),
  /** Chats this person may not delete, when the host says so; its refusal decides. */
  undeletableSessionIds: Schema.optionalKey(Schema.Array(boundedIdentity)),
  /** The host lets this person archive this Agent, and restore it again. */
  mayArchive: Schema.optionalKey(Schema.Boolean),
});

/**
 * An Agent record as decoded from the host: its identity, conversation host, and
 * which session operations this App is permitted to perform on it.
 */
export type AppAgent = Schema.Schema.Type<typeof appAgentSchema>;

/** The admitted AGENTS.list projection, containing only ids and display names. */
export const appAgentListResultSchema = z.lazy(() =>
  z.strictObject({
    agents: z.array(z.strictObject({ agentId: z.string(), name: z.string() })),
  }),
);

/**
 * Computer provisioning is a Team creation choice, separate from Home policy:
 * a new Computer, none, or one of the Team's existing Computers.
 */
export const appAgentComputerSchema = Schema.Union([
  Schema.Literals(["new", "none"]),
  Schema.Struct({ computerId: boundedIdentity }),
]);
/** The creation-time Computer choice for a new Agent. */
export type AppAgentComputer = Schema.Schema.Type<
  typeof appAgentComputerSchema
>;
/** One existing Computer the owner may attach to an Agent. */
export const appAgentComputerChoiceSchema = Schema.Struct({
  computerId: boundedIdentity,
  name: boundedIdentity,
  createdAt: Schema.Number.pipe(Schema.check(Schema.isInt())),
});
/** An existing Team Computer offered when creating an Agent. */
export type AppAgentComputerChoice = Schema.Schema.Type<
  typeof appAgentComputerChoiceSchema
>;
/**
 * The host's existing Computers for an Agent, or null when the host makes
 * no creation-time Computer choice at all.
 */
const appAgentComputerChoicesSchema = Schema.NullOr(
  Schema.Array(appAgentComputerChoiceSchema),
);
// A host of a later release may say more than this App knows. That is dropped.
const decodeComputerChoices = Schema.decodeUnknownSync(
  appAgentComputerChoicesSchema,
);
/** Attach an existing, owner-offered Computer without creating an Agent. */
export const appAgentAttachComputerInputSchema = Schema.Struct({
  agentId: boundedIdentity,
  computerId: boundedIdentity,
  requestId: boundedIdentity,
});
/** Owner selection of an existing Computer for an Agent. */
export type AppAgentAttachComputerInput = Schema.Schema.Type<
  typeof appAgentAttachComputerInputSchema
>;

/** Validates which Agent to archive or restore. */
export const appAgentArchiveInputSchema = Schema.Struct({
  agentId: boundedIdentity,
});
/** The Agent to archive or restore. */
export type AppAgentArchiveInput = Readonly<
  Schema.Schema.Type<typeof appAgentArchiveInputSchema>
>;
/**
 * What an archive or restore did. It took effect, where `settled` is false
 * while the host still brings its Agent lists and the Agent's schedules up to
 * date; or it was refused and changed nothing, for the reason it names: the
 * Agent is `working`, `waiting` for work it gave another Agent, `gone`, already
 * `archived`, asking about itself (`self`), or could not be checked
 * (`unreadable`); this person is `not_allowed` or `signed_out`; the App is not
 * approved for it (`app_not_approved`); or the Team is suspended.
 */
export const appAgentArchiveResultSchema = Schema.Union([
  Schema.Struct({ settled: Schema.Boolean }),
  Schema.Struct({
    refused: Schema.Literals([
      "working",
      "waiting",
      "not_allowed",
      "gone",
      "self",
      "unreadable",
      "archived",
      "app_not_approved",
      "signed_out",
      "team_suspended",
    ]),
  }),
]);
/** What an archive or restore did, or why it changed nothing. */
export type AppAgentArchiveResult = Schema.Schema.Type<
  typeof appAgentArchiveResultSchema
>;

/** Validates Agent creation input: a name, a caller-chosen request id, an
 * optional Computer provisioning choice and an optional chosen avatar. */
export const appAgentCreateInputSchema = Schema.Struct({
  name: boundedIdentity,
  requestId: boundedIdentity,
  computer: Schema.optionalKey(appAgentComputerSchema),
  avatar: Schema.optionalKey(appAgentAvatarSchema),
});
/**
 * Input for creating a new Agent: its name, a caller-chosen request id
 * for idempotency, whether to provision a new Computer for it, and the
 * avatar it wears (omitted, it wears its seeded avatar).
 */
export type AppAgentCreateInput = Readonly<
  Schema.Schema.Type<typeof appAgentCreateInputSchema>
>;

// What a host of a later release answers. An operation this App does not know is
// one it cannot use, so leaving it out only ever means fewer rights. A look it
// cannot draw is the Agent's own default.
const isSessionOperation = Schema.is(sessionOperationSchema);
const laterAgentSchema = appAgentSchema
  .mapFields(
    Struct.assign({
      avatar: Schema.declare(
        (value): value is z.input<typeof laterAvatarSchema> =>
          laterAvatarSchema.safeParse(value).success,
        { expected: "an Avatar" },
      ),
      sessionOperations: Schema.Array(Schema.String),
    }),
  )
  .pipe(
    Schema.decodeTo(Schema.toType(appAgentSchema), {
      decode: SchemaGetter.transform((agent) => ({
        ...agent,
        avatar:
          laterAvatarSchema.parse(agent.avatar) ?? seededAvatar(agent.agentId),
        sessionOperations: agent.sessionOperations.filter(isSessionOperation),
      })),
      encode: SchemaGetter.transform((agent) => agent),
    }),
  );
const decodeAgents = Schema.decodeUnknownSync(Schema.Array(laterAgentSchema));
const decodeAgent = Schema.decodeUnknownSync(laterAgentSchema);
const decodeAgentId = Schema.decodeUnknownSync(boundedIdentity);
const decodeArchiveInput = Schema.decodeUnknownSync(appAgentArchiveInputSchema);
const archiveResult = z
  .unknown()
  .transform((value) =>
    value === null
      ? null
      : Schema.decodeUnknownSync(appAgentArchiveResultSchema)(value),
  );
const decodeResponse = Schema.decodeUnknownSync(Schema.instanceOf(Response));

/** Live object-capability shape received from Cap'n Web. */
export type AppAgentTransportHandle = {
  /** Send one request to the Agent's session endpoint. */
  fetch(request: Request): Promise<Response>;
  /** Release the underlying object capability. */
  close(): Promise<void>;
  /** Synchronously release local resources, for `using` disposal. */
  [Symbol.dispose](): void;
};

/** Capability handle for listing the Agents in a directory. */
export type AppAgentListHandle = {
  /** List the Agents visible to this App in the directory. */
  list(): Promise<readonly AppAgent[]>;
  /** The archived Agents; null from a host released without them. */
  archived?(): Promise<readonly AppAgent[] | null>;
};
/** Capability handle for creating and managing Agents in a directory. */
export type AppAgentCreateHandle = {
  /** Create a new Agent with the given name and request id. */
  create(input: AppAgentCreateInput): Promise<AppAgent>;
  /** The Computers an Agent may use; null when the host offers no choice. */
  computers(): Promise<readonly AppAgentComputerChoice[] | null>;
  /** Attach one offered Computer, returning its current name for Home selection. */
  attachComputer(
    input: AppAgentAttachComputerInput,
  ): Promise<AppAgentComputerChoice>;
  /** Archive an idle Agent; null from a host released without it. */
  archive?(input: AppAgentArchiveInput): Promise<AppAgentArchiveResult | null>;
  /** Restore an archived Agent; null from a host released without it. */
  restore?(input: AppAgentArchiveInput): Promise<AppAgentArchiveResult | null>;
};
/**
 * Live capability handle for listing and creating Agents in a Team or
 * local-project directory, and opening transports to them.
 */
export type AppAgentDirectoryHandle = AppAgentListHandle &
  AppAgentCreateHandle & {
    /** Open a transport to the Agent identified by `agentId`. */
    open(input: { agentId: string }): Promise<AppAgentTransportHandle>;
    /** The member's inbox feed, limited to Agents this App may read. */
    openInbox(): Promise<AppAgentTransportHandle>;
  };

/** Capability to list the Agents visible to this App in read-only form. */
export const agentList: CapabilityContract<AppAgentListHandle> =
  defineCapability(
    "agent.list",
    1,
    z.lazy(() =>
      rpcHandleSchema(
        {
          list: rpcMethod(
            rpcDataSchema(
              z.unknown().transform((value) => decodeAgents(value)),
            ),
          ),
          archived: rpcMethod(
            rpcDataSchema(
              z
                .unknown()
                .transform((value) =>
                  value === null ? null : decodeAgents(value),
                ),
            ),
          ).optional(),
        },
        // Released hosts predate it.
        ["archived"],
      ),
    ),
  );
/** Capability to create and archive Agents, attach Computers and open transports. */
export const agentManage: CapabilityContract<
  Pick<
    AppAgentDirectoryHandle,
    "create" | "computers" | "attachComputer" | "open" | "archive" | "restore"
  >
> = defineCapability(
  "agent.manage",
  2,
  z.lazy(() =>
    rpcHandleSchema(
      {
        open: rpcMethod(rpcFetchHandleSchema),
        attachComputer: rpcMethod(
          rpcDataSchema(
            z
              .unknown()
              .transform((value) =>
                Schema.decodeUnknownSync(appAgentComputerChoiceSchema)(value),
              ),
          ),
        ),
        computers: rpcMethod(
          rpcDataSchema(
            z.unknown().transform((value) => decodeComputerChoices(value)),
          ),
        ),
        create: rpcMethod(
          rpcDataSchema(z.unknown().transform((value) => decodeAgent(value))),
        ),
        archive: rpcMethod(rpcDataSchema(archiveResult)).optional(),
        restore: rpcMethod(rpcDataSchema(archiveResult)).optional(),
      },
      // Released hosts predate them.
      ["archive", "restore"],
    ),
  ),
);
/** Validates Agent rename input: the target Agent and its new display name. */
export const appAgentRenameInputSchema = Schema.Struct({
  agentId: boundedIdentity,
  name: boundedIdentity,
});
/**
 * Input for renaming an existing Agent: its id and the owner's chosen
 * replacement display name.
 */
export type AppAgentRenameInput = Readonly<
  Schema.Schema.Type<typeof appAgentRenameInputSchema>
>;
/** Capability handle for renaming an Agent the owner already created. */
export type AppAgentRenameHandle = {
  /** Rename an existing Agent and return its updated record. */
  rename(input: AppAgentRenameInput): Promise<AppAgent>;
};
/** Owner-only capability to rename an existing Agent; not every host grants it. */
export const agentRename: CapabilityContract<AppAgentRenameHandle> =
  defineCapability(
    "agent.rename",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        rename: rpcMethod(
          rpcDataSchema(z.unknown().transform((value) => decodeAgent(value))),
        ),
      }),
    ),
  );
/** Rename an Agent through the host-granted owner-only capability. */
export async function renameAppAgent(
  capabilities: CapabilityDirectory,
  input: AppAgentRenameInput,
): Promise<AppAgent> {
  const request = Schema.decodeUnknownSync(appAgentRenameInputSchema)(input);
  const agent = await capabilities.require(agentRename).rename(request);
  return decodeAgent(agent);
}

/** Validates Stop all input: the Agent whose tree to stop. */
export const appAgentStopInputSchema = Schema.Struct({
  agentId: boundedIdentity,
});
/** Input for Stop all: the Agent to stop along with every Agent it spawned. */
export type AppAgentStopInput = Readonly<
  Schema.Schema.Type<typeof appAgentStopInputSchema>
>;
/** Capability handle for stopping an Agent and the Agents it spawned. */
export type AppAgentStopHandle = {
  /** Stop the Agent and its helpers, helpers first, and report each one. */
  stopAll(input: AppAgentStopInput): Promise<AgentStopAllResult>;
};
/**
 * Stop all for an Agent this App may manage: its running turns and queued
 * prompts are cancelled and its schedules paused, and the same for every
 * Agent it spawned. Nothing is deleted. Not every host grants it.
 */
export const agentStop: CapabilityContract<AppAgentStopHandle> =
  defineCapability(
    "agent.stop",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        stopAll: rpcMethod(rpcDataSchema(agentStopAllResultSchema)),
      }),
    ),
  );
/** Stop an Agent and the Agents it spawned through the host-granted capability. */
export async function stopAppAgentTree(
  capabilities: CapabilityDirectory,
  input: AppAgentStopInput,
): Promise<AgentStopAllResult> {
  const request = Schema.decodeUnknownSync(appAgentStopInputSchema)(input);
  return agentStopAllResultSchema.parse(
    await capabilities.require(agentStop).stopAll(request),
  );
}

/**
 * One notice for a Stop all, never one per helper. Counts name only confirmed
 * stops; then one plain sentence for each Agent that may still be running,
 * carrying its actual cause.
 */
export function agentStopAllSummary(
  result: AgentStopAllResult,
): Readonly<{ tone: "success" | "warning"; message: string }> {
  const root = result.agents.find(
    ({ agentId }) => agentId === result.rootAgentId,
  );
  const helpers = result.agents.filter(
    ({ agentId, outcome }) =>
      agentId !== result.rootAgentId && outcome === "stopped",
  ).length;
  const helperText = `${String(helpers)} helper${helpers === 1 ? "" : "s"}`;
  const stopped =
    root?.outcome === "stopped"
      ? `Stopped ${root.name}${helpers > 0 ? ` and ${helperText}` : ""}`
      : helpers > 0
        ? `Stopped ${helperText}${root?.outcome === "idle" ? `; ${root.name} already idle` : ""}`
        : "No running turns to stop";
  const pausedSchedules = result.schedules.filter(
    ({ outcome }) => outcome === "paused",
  ).length;
  const pausedText =
    pausedSchedules === 0
      ? ""
      : `; paused ${String(pausedSchedules)} schedule${pausedSchedules === 1 ? "" : "s"}`;
  const unconfirmed = [
    ...result.agents.flatMap((agent) =>
      agent.outcome === "failed"
        ? [`${agent.name} may still be running: ${agent.reason}.`]
        : [],
    ),
    ...result.schedules.flatMap((schedule) =>
      schedule.outcome === "failed"
        ? [
            `${schedule.agentId} has schedules that may still be active: ${schedule.reason}.`,
          ]
        : [],
    ),
    ...result.discoveryFailures.map(
      ({ agentId, reason }) =>
        `${agentId} could not be checked and may still be running: ${reason}.`,
    ),
    ...(result.notPermitted === 0
      ? []
      : [
          result.notPermitted === 1
            ? "1 helper you may not stop was left as it was."
            : `${String(result.notPermitted)} helpers you may not stop were left as they were.`,
        ]),
  ];
  return unconfirmed.length === 0
    ? { tone: "success", message: `${stopped}${pausedText}` }
    : {
        tone: "warning",
        message: `${stopped}${pausedText}. ${unconfirmed.join(" ")}`,
      };
}

/** Validates avatar input: the target Agent and the avatar it now wears. */
export const appAgentAvatarInputSchema = Schema.Struct({
  agentId: boundedIdentity,
  avatar: appAgentAvatarSchema,
});
/** Input for changing an existing Agent's avatar. */
export type AppAgentAvatarInput = Readonly<
  Schema.Schema.Type<typeof appAgentAvatarInputSchema>
>;
/** Capability handle for changing an Agent's avatar. */
export type AppAgentAvatarHandle = {
  /** Set an existing Agent's avatar and return its updated record. */
  setAvatar(input: AppAgentAvatarInput): Promise<AppAgent>;
};
/** Owner-only capability to change an existing Agent's avatar; not every host grants it. */
export const agentAvatar: CapabilityContract<AppAgentAvatarHandle> =
  defineCapability(
    "agent.avatar",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        setAvatar: rpcMethod(
          rpcDataSchema(z.unknown().transform((value) => decodeAgent(value))),
        ),
      }),
    ),
  );
/** Change an Agent's avatar through the host-granted owner-only capability. */
export async function setAppAgentAvatar(
  capabilities: CapabilityDirectory,
  input: AppAgentAvatarInput,
): Promise<AppAgent> {
  const request = Schema.decodeUnknownSync(appAgentAvatarInputSchema)(input);
  const agent = await capabilities.require(agentAvatar).setAvatar(request);
  return decodeAgent(agent);
}

/** Validates a read of one Agent's AGENTS.md. */
export const appAgentInstructionsReadInputSchema = Schema.Struct({
  agentId: boundedIdentity,
});
/**
 * Validates the owner's replacement of one Agent's AGENTS.md. `expectedContent`
 * is the text the owner last read; null creates the file only while it is
 * still absent. A file that changed since then is a CONFLICT, so an edit the
 * Agent made is never overwritten. The host states the size limit.
 */
export const appAgentInstructionsSetInputSchema = Schema.Struct({
  agentId: boundedIdentity,
  expectedContent: Schema.NullOr(Schema.String),
  content: Schema.String,
});
/**
 * The AGENTS.md on one Agent's Home Computer. `home` is null when the Agent has
 * no Home, and then `content` is null and nothing can be saved. `limit` is the
 * host's byte limit for the file.
 */
export const appAgentInstructionsSchema = Schema.Struct({
  agentId: boundedIdentity,
  /** Present only while this host's Home repair is pending or has failed. */
  homeRepair: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({
        computerId: boundedIdentity,
        state: Schema.Literal("pending"),
      }),
      Schema.Struct({
        computerId: boundedIdentity,
        state: Schema.Literal("failed"),
        reason: Schema.String.pipe(
          Schema.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
        ),
        at: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
      }),
    ]),
  ),
  home: Schema.NullOr(Schema.Struct({ name: Schema.String })),
  content: Schema.NullOr(Schema.String),
  bytes: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
  limit: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
});
/** One Agent's AGENTS.md. */
export type AppAgentInstructions = Readonly<
  Schema.Schema.Type<typeof appAgentInstructionsSchema>
>;
/** Input for replacing one Agent's AGENTS.md. */
export type AppAgentInstructionsSetInput = Readonly<
  Schema.Schema.Type<typeof appAgentInstructionsSetInputSchema>
>;
/** Capability handle for reading and replacing an Agent's AGENTS.md. */
export type AppAgentInstructionsHandle = {
  /** Read the AGENTS.md on this Agent's Home Computer. */
  read(
    input: Readonly<
      Schema.Schema.Type<typeof appAgentInstructionsReadInputSchema>
    >,
  ): Promise<AppAgentInstructions>;
  /** Replace it. The Agent reads the file on its next run, after the host's own instructions. */
  set(input: AppAgentInstructionsSetInput): Promise<AppAgentInstructions>;
};
/** Owner-only capability over an Agent's AGENTS.md on its Home Computer; not every host grants it. */
export const agentInstructions: CapabilityContract<AppAgentInstructionsHandle> =
  defineCapability(
    "agent.instructions",
    2,
    z.lazy(() =>
      rpcHandleSchema({
        read: rpcMethod(
          rpcDataSchema(
            z
              .unknown()
              .transform((value) =>
                Schema.decodeUnknownSync(appAgentInstructionsSchema)(value),
              ),
          ),
        ),
        set: rpcMethod(
          rpcDataSchema(
            z
              .unknown()
              .transform((value) =>
                Schema.decodeUnknownSync(appAgentInstructionsSchema)(value),
              ),
          ),
        ),
      }),
    ),
  );
/** Read an Agent's AGENTS.md through the owner-only capability. */
export async function readAppAgentInstructions(
  capabilities: CapabilityDirectory,
  agentId: string,
): Promise<AppAgentInstructions> {
  const request = Schema.decodeUnknownSync(appAgentInstructionsReadInputSchema)(
    {
      agentId,
    },
  );
  return Schema.decodeUnknownSync(appAgentInstructionsSchema)(
    await capabilities.require(agentInstructions).read(request),
  );
}
/** Replace an Agent's AGENTS.md through the owner-only capability. */
export async function setAppAgentInstructions(
  capabilities: CapabilityDirectory,
  input: AppAgentInstructionsSetInput,
): Promise<AppAgentInstructions> {
  const request = Schema.decodeUnknownSync(appAgentInstructionsSetInputSchema)(
    input,
  );
  return Schema.decodeUnknownSync(appAgentInstructionsSchema)(
    await capabilities.require(agentInstructions).set(request),
  );
}

/** One Agent's App-tool policy, as the owner-only policy capability reports it. */
export const appAgentToolPolicyStatusSchema = z.lazy(() =>
  z.union([
    z.object({ status: z.literal("pending"), revision: z.string() }),
    z.object({ status: z.literal("approved"), revision: z.string() }),
  ]),
);
/** Whether an Agent's App tools are still pending the owner's approval. */
export type AppAgentToolPolicyStatus = z.infer<
  typeof appAgentToolPolicyStatusSchema
>;
/** The outcome of an owner's direct App-tool approval. */
export const appAgentToolPolicyResultSchema = z.lazy(() =>
  z.union([appAgentToolPolicyStatusSchema, z.object({ error: z.string() })]),
);
/** The outcome of an owner's direct App-tool approval. */
export type AppAgentToolPolicyResult = z.infer<
  typeof appAgentToolPolicyResultSchema
>;
/** Capability handle for reading and approving an Agent's App-tool policy. */
export type AppAgentToolPolicyHandle = {
  /** This Agent's current policy status, or `null` for no such Agent. */
  status(input: { agentId: string }): Promise<AppAgentToolPolicyStatus | null>;
  /** Approve (or re-request) this Agent's App tools under a CAS revision. */
  approve(input: {
    agentId: string;
    level: "read" | "write";
    expectedRevision: string | null;
  }): Promise<AppAgentToolPolicyResult>;
};
/** Owner-only capability to read and approve an Agent's App-tool policy. */
export const agentToolPolicy: CapabilityContract<AppAgentToolPolicyHandle> =
  defineCapability(
    "agent.toolPolicy",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        status: rpcMethod(
          rpcDataSchema(z.union([appAgentToolPolicyStatusSchema, z.null()])),
        ),
        approve: rpcMethod(rpcDataSchema(appAgentToolPolicyResultSchema)),
      }),
    ),
  );

/** One installed App that can add its prompt and tools to an Agent's runs. */
export const appAgentExtensionSchema = z.lazy(() =>
  z.object({ installationId: z.string(), name: z.string() }),
);
/** One hosted extension an Agent has attached, or could attach. */
export type AppAgentExtension = z.infer<typeof appAgentExtensionSchema>;
/** An Agent's hosted extensions: what is attached now and what the owner could attach. */
export const appAgentExtensionsSchema = z.lazy(() =>
  z.object({
    agentId: z.string(),
    attached: z.array(appAgentExtensionSchema),
    available: z.array(appAgentExtensionSchema),
  }),
);
/** An Agent's hosted extensions. */
export type AppAgentExtensions = z.infer<typeof appAgentExtensionsSchema>;
/**
 * Why a host refused to attach or detach: the Agent is unknown, the caller is
 * not the owner, or the installation is not an enabled App whose current
 * Release declares the Agent extension methods.
 */
export const appAgentExtensionRefusalSchema = z.lazy(() =>
  z.object({ error: z.enum(["not_found", "not_granted", "not_extension"]) }),
);
/** The outcome of attaching or detaching: the Agent's extensions after, or a refusal. */
export const appAgentExtensionsResultSchema = z.lazy(() =>
  z.union([appAgentExtensionsSchema, appAgentExtensionRefusalSchema]),
);
/** The outcome of attaching or detaching a hosted extension. */
export type AppAgentExtensionsResult = z.infer<
  typeof appAgentExtensionsResultSchema
>;
/** Capability handle for the owner's hosted-extension attachments on an Agent. */
export type AppAgentExtensionsHandle = {
  /** This Agent's extensions, or `null` for no such Agent. */
  list(input: { agentId: string }): Promise<AppAgentExtensions | null>;
  /** Attach an installed extension to this Agent. */
  attach(input: {
    agentId: string;
    installationId: string;
  }): Promise<AppAgentExtensionsResult>;
  /** Detach it. Detaching only ever removes authority. */
  detach(input: {
    agentId: string;
    installationId: string;
  }): Promise<AppAgentExtensionsResult>;
};
/**
 * Owner-only capability to attach hosted extensions to an Agent, so an installed
 * App can add its prompt and tools to that Agent's runs. Not every host grants it.
 */
export const agentExtensions: CapabilityContract<AppAgentExtensionsHandle> =
  defineCapability(
    "agent.extensions",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        list: rpcMethod(
          rpcDataSchema(z.union([appAgentExtensionsSchema, z.null()])),
        ),
        attach: rpcMethod(rpcDataSchema(appAgentExtensionsResultSchema)),
        detach: rpcMethod(rpcDataSchema(appAgentExtensionsResultSchema)),
      }),
    ),
  );

/**
 * Capability for read-only Agent sessions: open a transport to an
 * existing Agent, or read the member's inbox feed.
 */
export const agentSessionRead: CapabilityContract<
  Pick<AppAgentDirectoryHandle, "open" | "openInbox">
> = defineCapability(
  "agent.read",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      open: rpcMethod(rpcFetchHandleSchema),
      openInbox: rpcMethod(rpcFetchHandleSchema),
    }),
  ),
);
/**
 * Capability for read-write Agent sessions: open a transport to an
 * existing Agent and send to it, including the member's inbox feed.
 */
export const agentSessionWrite: CapabilityContract<
  Pick<AppAgentDirectoryHandle, "open" | "openInbox">
> = defineCapability(
  "agent.send",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      open: rpcMethod(rpcFetchHandleSchema),
      openInbox: rpcMethod(rpcFetchHandleSchema),
    }),
  ),
);

/** List the Agents in the host-granted Team or local-project scope. */
export async function listAppAgents(
  capabilities: CapabilityDirectory,
): Promise<readonly AppAgent[]> {
  return decodeAgents(await capabilities.require(agentList).list());
}

/** Create an Agent through the Team directory selected by the host. */
export async function createAppAgent(
  capabilities: CapabilityDirectory,
  input: AppAgentCreateInput,
): Promise<AppAgent> {
  const request = Schema.decodeUnknownSync(appAgentCreateInputSchema)(input);
  const agent = await restoringAppError(() =>
    capabilities.require(agentManage).create(request),
  );
  return decodeAgent(agent);
}

/**
 * The Computers an Agent may use, newest first, or null when the host
 * makes no creation-time Computer choice.
 */
export async function listAppAgentComputers(
  capabilities: CapabilityDirectory,
): Promise<readonly AppAgentComputerChoice[] | null> {
  const choices = decodeComputerChoices(
    await capabilities.require(agentManage).computers(),
  );
  return choices === null
    ? null
    : [...choices].sort((a, b) => b.createdAt - a.createdAt);
}

/** Attach through the current owner-granted Agent management capability. */
export async function attachAppAgentComputer(
  capabilities: CapabilityDirectory,
  input: AppAgentAttachComputerInput,
): Promise<AppAgentComputerChoice> {
  const request = Schema.decodeUnknownSync(appAgentAttachComputerInputSchema)(
    input,
  );
  return Schema.decodeUnknownSync(appAgentComputerChoiceSchema)(
    await restoringAppError(() =>
      capabilities.require(agentManage).attachComputer(request),
    ),
  );
}

/** What an App hears from a host that was released before archiving. */
const archiveUnavailable = () =>
  new AppError("Archiving Agents is not available on this host.", {
    code: "CAPABILITY_DENIED",
    retryable: false,
  });

/** Archive an idle Agent. Its chats and files stay; its schedules pause. */
export async function archiveAppAgent(
  capabilities: CapabilityDirectory,
  input: AppAgentArchiveInput,
): Promise<AppAgentArchiveResult> {
  const request = decodeArchiveInput(input);
  const result = await restoringAppError(
    async () =>
      (await capabilities.require(agentManage).archive?.(request)) ?? null,
  );
  if (result === null) throw archiveUnavailable();
  return result;
}

/** Restore an archived Agent and the schedules that archiving paused. */
export async function restoreAppAgent(
  capabilities: CapabilityDirectory,
  input: AppAgentArchiveInput,
): Promise<AppAgentArchiveResult> {
  const request = decodeArchiveInput(input);
  const result = await restoringAppError(
    async () =>
      (await capabilities.require(agentManage).restore?.(request)) ?? null,
  );
  if (result === null) throw archiveUnavailable();
  return result;
}

/** The archived Agents this App may see; other lists leave them out. */
export async function listArchivedAppAgents(
  capabilities: CapabilityDirectory,
): Promise<readonly AppAgent[]> {
  const agents = await restoringAppError(
    async () => (await capabilities.require(agentList).archived?.()) ?? null,
  );
  if (agents === null) throw archiveUnavailable();
  return agents;
}

/**
 * A Fetch-based transport to one Agent's session endpoint, scoped to
 * this App and safe to hand to an HTTP client adapter.
 */
export type AppAgentTransport = Readonly<{
  /** Private location used only by Shiitake's existing HTTP client adapter. */
  baseUrl: string;
  /** Send a request to the Agent's session endpoint. */
  fetch: typeof globalThis.fetch;
  /** Close the transport and release the underlying Agent connection. */
  close: () => Promise<void>;
}>;

/**
 * Keep read and write handles separate while owning their shared connection
 * lifetime. `address` admits a caller's target and names the host route.
 */
async function openOperationHandles(
  openRead: () => Promise<AppAgentTransportHandle>,
  openWrite: () => Promise<AppAgentTransportHandle>,
  address: (target: URL) => URL,
) {
  const read = await openRead();
  let write: Promise<AppAgentTransportHandle> | undefined;
  let closing: Promise<void> | undefined;
  const ensureOpen = () => {
    if (closing)
      throw new AppError("The Agent connection is closed", {
        code: "DISCONNECTED",
        retryable: true,
      });
  };
  const closeHandle = async (handle: AppAgentTransportHandle) => {
    try {
      await handle.close();
    } finally {
      handle[Symbol.dispose]();
    }
  };
  const closeWrite = async () => {
    if (!write) return;
    const [opened] = await Promise.allSettled([write]);
    // Fetch owns an acquisition failure; no write resource was acquired to close.
    if (opened.status === "fulfilled") await closeHandle(opened.value);
  };
  return {
    fetch: async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      const called = new Request(input, init);
      const request = new Request(address(new URL(called.url)), called);
      ensureOpen();
      request.signal.throwIfAborted();
      const handle =
        request.method === "GET" ||
        request.method === "HEAD" ||
        openRead === openWrite
          ? read
          : await (write ??= openWrite());
      ensureOpen();
      request.signal.throwIfAborted();
      const response = decodeResponse(await handle.fetch(request));
      if (response.body === null) return response;
      // Request signals do not cross Cap'n Web. Cancelling the local response
      // pipeline cancels its remote body, including EventSource's locked reader.
      // Node's Request follows its source signal only while the Request itself
      // is alive. The stream keeps its transformer until it ends, so hold there
      // every link from the caller's signal to the one the pipe listens to.
      const relay = {
        followed: [input, init, called, request],
        transform(
          chunk: Uint8Array,
          controller: TransformStreamDefaultController<Uint8Array>,
        ) {
          controller.enqueue(chunk);
        },
      };
      return new Response(
        response.body.pipeThrough(new TransformStream(relay), {
          signal: request.signal,
        }),
        response,
      );
    },
    close: (): Promise<void> => {
      if (!closing) {
        closing = Promise.all([closeHandle(read), closeWrite()]).then(
          () => undefined,
        );
        void closing.catch((cause: unknown) => {
          reportCatchFailure("agents.close", cause);
        });
      }
      return closing;
    },
  };
}

const transportBaseUrl = "https://agent-session.fungi.invalid";

/**
 * Adapt one live object capability to Fetch without exposing the parent's
 * authenticated URL or credentials to the isolated App.
 */
export async function openAppAgent(
  capabilities: CapabilityDirectory,
  input: { agentId: string },
): Promise<AppAgentTransport> {
  const agentId = decodeAgentId(input.agentId);
  // Shiitake uses this address as Session identity; reopening the same Agent
  // must share a key without aliasing another Agent's identically named Session.
  const agentPath = `/agents/id-${encodeURIComponent(agentId)}`;
  const baseUrl = `${transportBaseUrl}${agentPath}`;
  const directory = capabilities.has(agentSessionRead)
    ? capabilities.require(agentSessionRead)
    : capabilities.has(agentSessionWrite)
      ? capabilities.require(agentSessionWrite)
      : capabilities.require(agentManage);
  const openRead = () => directory.open({ agentId });
  const openWrite = capabilities.has(agentSessionRead)
    ? () =>
        (capabilities.has(agentSessionWrite)
          ? capabilities.require(agentSessionWrite)
          : capabilities.require(agentManage)
        ).open({ agentId })
    : openRead;
  const handles = await openOperationHandles(openRead, openWrite, (target) => {
    if (
      target.origin !== transportBaseUrl ||
      !target.pathname.startsWith(`${agentPath}/`)
    )
      throw new AppError("The Agent request target is invalid", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    // The capability already owns Agent selection. Preserve its ordinary
    // /sessions and /acp routes while removing the local identity prefix.
    target.pathname = target.pathname.slice(agentPath.length);
    return target;
  });

  return Object.freeze({ baseUrl, fetch: handles.fetch, close: handles.close });
}

const inboxBaseUrl = `${transportBaseUrl}/member`;

/**
 * Open the member's inbox feed through the host. The Hub owns the feed and
 * filters it to the Agents this App may read; the App never sees the URL.
 */
export async function openAppInbox(
  capabilities: CapabilityDirectory,
): Promise<AppAgentTransport> {
  const contract = capabilities.has(agentSessionRead)
    ? agentSessionRead
    : agentSessionWrite;
  const openRead = () => capabilities.require(contract).openInbox();
  const openWrite = capabilities.has(agentSessionRead)
    ? () => capabilities.require(agentSessionWrite).openInbox()
    : openRead;
  const handles = await openOperationHandles(openRead, openWrite, (target) => {
    if (
      target.origin !== transportBaseUrl ||
      !target.pathname.startsWith("/member/inbox")
    )
      throw new AppError("The inbox request target is invalid", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    target.pathname = target.pathname.slice("/member".length);
    return target;
  });
  return Object.freeze({
    baseUrl: inboxBaseUrl,
    fetch: handles.fetch,
    close: handles.close,
  });
}
