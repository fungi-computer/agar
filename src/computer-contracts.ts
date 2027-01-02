import * as z from "zod";

/**
 * Set on a file response when the host could not ask the running Computer: the
 * bytes are its last saved copy, and something running there may hold newer.
 */
export const computerSavedCopyHeader = "X-Fungi-Saved-Copy";

/** A native file refusal's closed cause, beside its existing plain-word reason. */
export const computerFileReadReasonSchema = /* @__PURE__ */ z.enum([
  "image_preview_not_configured",
  "computer_status_unknown",
  "computer_read_unavailable",
  "computer_read_cancelled",
]);

/** Native file HTTP refusals keep the Computer's words and name the same cause in logs and Apps. */
export const computerFileReadRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.object({ code: computerFileReadReasonSchema, reason: z.string() }),
);

/** Existing attachment budget operation kinds shared by Computer and Media. */
export const connectorOperationBudgetKindSchema = /* @__PURE__ */ z.enum([
  "exec",
  "write",
  "media",
]);

/** Existing owner budget refusal; it remains a domain result, not a wire envelope. */
export const connectorOperationBudgetRefusalSchema = /* @__PURE__ */ z.lazy(
  () =>
    z.strictObject({
      error: z.literal("attachment_budget_exceeded"),
      kind: connectorOperationBudgetKindSchema,
      retryAfterMs: z.number(),
    }),
);

/**
 * The host could not tell why the Computer did not answer. `ref` names the
 * host log line that holds the cause, so a report maps to it. A bare
 * `{ error: "unavailable" }` stays valid in each refusal schema below.
 */
export const appComputerUnavailableSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.literal("unavailable"),
    ref: z.string().min(1).max(128),
  }),
);

/** Computer admission refusals returned before native dispatch. */
export const appComputerAdmissionRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([
    z.strictObject({
      error: z.enum([
        "revoked",
        "not_granted",
        "command_list",
        "grantor_lost_authority",
        "unavailable",
      ]),
    }),
    appComputerUnavailableSchema,
    connectorOperationBudgetRefusalSchema,
  ]),
);

/** Existing Computer broker argument refusals. */
export const appComputerInputRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.enum(["too_large", "invalid_path", "invalid"]),
  }),
);

/**
 * Why the Computer refused or could not run a dispatched request: its own
 * status answers (`not_granted`, `too_large`, `conflict`), a full host
 * (`capacity`), a Team without Computer credit (`unfunded`), an admission
 * check that could not run (`admission_unavailable`), no machine to run on
 * (`backend_unavailable`), or an unknown cause (`unavailable`, with its log
 * ref). The host sends the named causes and the ref only to an App released at
 * or after {@link appComputerNamedRefusalsDate}; any other App gets
 * `{ error: "unavailable" }` (see {@link appComputerNamedRefusalSchema}).
 */
export const appComputerDispatchRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([
    z.strictObject({
      error: z.enum([
        "not_granted",
        "command_list",
        "too_large",
        "conflict",
        "capacity",
        "unfunded",
        "admission_unavailable",
        "backend_unavailable",
        "unavailable",
      ]),
    }),
    appComputerUnavailableSchema,
  ]),
);

/**
 * The first backend compatibility date whose Apps decode the named refusals.
 * Staging's recorded maximum was 2026-09-25 on 2026-11-26. Production's maximum
 * remains unmeasured: production rollout requires a current Release-date check
 * and a separate rollout decision. This cutoff is below the next workerd flag
 * default (2026-10-01) and within the measured npm Oyster Loader date range.
 * The Hub sends named refusals to verified Releases declaring this date or later;
 * the date alone does not establish that an existing bundle can decode them.
 */
export const appComputerNamedRefusalsDate = "2026-09-30";

/**
 * The named refusals the host sends only to an App whose verified release dates
 * itself at or after {@link appComputerNamedRefusalsDate}. Every other App
 * decodes only the plain shapes, so the host answers each of these
 * `{ error: "unavailable" }` and keeps the real cause in its audit line.
 */
export const appComputerNamedRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([
    z.strictObject({
      error: z.enum([
        "capacity",
        "unfunded",
        "admission_unavailable",
        "backend_unavailable",
      ]),
    }),
    appComputerUnavailableSchema,
  ]),
);

/**
 * The file refusals a Computer names for itself, each with its own words: a
 * folder moved into itself, the Workspace folder moved or deleted, a
 * read-only folder, full storage, and an attached machine that is offline
 * when a write must not replace its newer changes. Like the named refusals,
 * they reach only an App released at or after
 * {@link appComputerNamedRefusalsDate}; an older App gets `invalid`, the code
 * it already words.
 */
export const appComputerNamedFileRefusalSchema = /* @__PURE__ */ z.enum([
  "into_itself",
  "workspace_folder",
  "read_only",
  "storage_full",
  "unsynced",
]);

/** An execution wait can time out while its durable request remains identifiable. */
export const appComputerExecTimeoutSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.literal("timeout"),
    requestId: z.string(),
  }),
);

/** Every code a Computer refusal can carry, including per-operation `not_found`. */
export const appComputerRefusalCodeSchema = /* @__PURE__ */ z.enum([
  "revoked",
  "not_granted",
  "command_list",
  "grantor_lost_authority",
  "attachment_budget_exceeded",
  "too_large",
  "invalid_path",
  "invalid",
  "not_found",
  "conflict",
  "timeout",
  "capacity",
  "unfunded",
  "admission_unavailable",
  "backend_unavailable",
  "binding_unavailable",
  "into_itself",
  "workspace_folder",
  "read_only",
  "storage_full",
  "unsynced",
  "unavailable",
]);
export type AppComputerRefusalCode = z.output<
  typeof appComputerRefusalCodeSchema
>;

/**
 * A Computer refusal that is a code alone, or `unavailable` with its log
 * ref: what an App method passes on when the Computer declined. Budget and
 * timeout refusals keep their own schemas above.
 */
export type AppComputerPlainRefusal = z.output<
  typeof appComputerPlainRefusalSchema
>;
export const appComputerPlainRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([
    z.strictObject({
      error: appComputerRefusalCodeSchema.exclude([
        "attachment_budget_exceeded",
        "timeout",
      ]),
    }),
    appComputerUnavailableSchema,
  ]),
);

/** Why Start is refused while our own database can't be reached. */
export const startWithoutDatabaseMessage =
  "We can't reach our database right now, so this Computer can't start. Nothing is lost. Try again in a moment.";

/**
 * What every surface says when the Computer did not answer and nothing more is
 * known. Retrying later is the right answer, so it never advises reloading.
 */
export const computerUnreachableMessage =
  "Your Computer isn't answering right now.";

/**
 * Why a save was refused while a machine attached to the Computer is offline.
 * An App never learns which machine: its name is the member's, not the App's.
 */
export const unsyncedMessage =
  "A machine attached to this Computer is offline, so saving could overwrite its newer changes. Reconnect it, then save again.";

/** " (ref abc)" for an unknown cause, so a report maps to its log line. */
function refSuffix(ref: string | undefined): string {
  return ref === undefined || ref === "" ? "" : ` (ref ${ref})`;
}

// What the Computer said, in plain words. Each sentence names the cause and
// none shows a raw code. Reviewed in this one table.
const computerRefusalCopy = {
  revoked: () => "This App's access to the Computer was removed.",
  not_granted: () => "This App doesn't have access to this Computer.",
  command_list: () =>
    "This Computer's command list doesn't allow these commands. Ask its creator or a Team owner/admin for access.",
  grantor_lost_authority: () =>
    "The person who gave this App Computer access no longer has it.",
  attachment_budget_exceeded: () =>
    "This App is already doing as much on this Computer as it can at once. Try again when something finishes.",
  too_large: () =>
    "That's too large for the Computer to take. Try something smaller.",
  invalid_path: () => "That path isn't allowed on this Computer.",
  invalid: () => "The Computer couldn't accept that request as written.",
  not_found: () => "That file or folder isn't on the Computer.",
  conflict: () =>
    "It changed on the Computer while this was running. Reload it and try again.",
  timeout: () =>
    "This is taking longer than an App can wait. Start it in the background, then check on it.",
  capacity: () =>
    "The Computer's host is full right now. Try again in a minute.",
  unfunded: () =>
    "This Team is out of Computer credit. Add credit to keep using it.",
  admission_unavailable: () =>
    "We couldn't check this Computer's access just now. Try again shortly.",
  binding_unavailable: () => "This host doesn't offer this Computer operation.",
  backend_unavailable: () =>
    "The machine behind this Computer isn't available right now. Try again shortly.",
  into_itself: () => "A folder can't move into itself.",
  workspace_folder: () =>
    "The Computer's workspace folder can't be moved or deleted.",
  read_only: () => "That folder is read-only. Choose another folder.",
  storage_full: () =>
    "The Computer's storage is full. Delete files you don't need, then try again.",
  unsynced: () => unsyncedMessage,
  unavailable: (ref) =>
    `${computerUnreachableMessage.replace(/\.$/u, "")}${refSuffix(ref)}.`,
} satisfies Readonly<
  Record<AppComputerRefusalCode, (ref: string | undefined) => string>
>;

/**
 * The plain sentence for a Computer refusal code, for any runtime (an App
 * backend's result rows, or a UI through `describeComputerRefusal`). Pass the
 * `ref` an `unavailable` refusal carries so the sentence names its log line.
 */
export function computerRefusalMessage(
  code: AppComputerRefusalCode,
  ref?: string,
): string {
  return computerRefusalCopy[code](ref);
}

/**
 * How the stop reason of a Computer put to sleep for a paying Team's start
 * begins. Its owner did nothing wrong, so surfaces show it as news, not a fault.
 */
export const computerMadeRoomNotice =
  "a paying Team needed the room on its full server, so it was put to sleep.";

/** The close reason of a terminal or SSH session ended to make that room. */
export const computerMadeRoomSessionLine =
  "A paying Team needed the room on this server. Your Workspace is saved.";
/** The close code that carries it: a client shows the line and does not reconnect. */
export const computerMadeRoomCloseCode = 4409;

// One grammar for `fungi computer ssh`, so the Hub and the client cannot part:
// the Hub admits the id and answers the alias, and the client checks the alias
// before it reaches an ssh argument and a known_hosts line. The id fits the VM
// host's certificate key id and never starts with `-`, which ssh would read as
// an option.
const sshComputerId = "[A-Za-z0-9][A-Za-z0-9_.-]{0,127}";
const sshAliasDomain = "computer.fungi";

/** The Computer ids SSH is offered for, `computer_` ids among them. */
export const computerSshIdSchema = /* @__PURE__ */ (() =>
  z.string().regex(new RegExp(`^${sshComputerId}$`, "u")))();

/** The name the client pins this Computer's SSH host key under. */
export const computerSshHostKeyAlias = (computerId: string) =>
  `${computerId}.${sshAliasDomain}`;

/** A {@link computerSshHostKeyAlias} of an admitted id, and nothing else. */
export const computerSshHostKeyAliasSchema = /* @__PURE__ */ (() =>
  z
    .string()
    .regex(
      new RegExp(
        `^${sshComputerId}\\.${sshAliasDomain.replaceAll(".", "\\.")}$`,
        "u",
      ),
    ))();

/**
 * What a start queued behind a full host tells its owner, in one plain line:
 * how many starts are ahead. Position 1 is the head of the queue. Every
 * surface that shows a queued Computer says this, so the words live here.
 */
export function computerQueueNotice(position: number): string {
  const ahead = position - 1;
  return ahead <= 0
    ? "Waiting for a free server: you're next."
    : `Waiting for a free server: ${String(ahead)} ahead of you.`;
}

/**
 * The one idle window: a Computer with no operation in flight, no open
 * terminal, no command Fungi started that is still running and no traffic the
 * host sees to its VM is stopped this long after its last activity, freeing its
 * host slot. Its files are saved first and it starts again on its next use.
 * An Agent that is only thinking, with no command running, does not hold it.
 */
export const computerContainerSleepAfterMs = 10 * 60 * 1_000;

const minuteMs = 60 * 1_000;
const hourMs = 60 * minuteMs;

/**
 * The idle window in plain words ("10 minutes", "an hour"), read from
 * {@link computerContainerSleepAfterMs} so no screen, route description or help
 * text carries its own number.
 */
export function computerIdleSleepAfterText(
  windowMs: number = computerContainerSleepAfterMs,
): string {
  if (windowMs % hourMs === 0) {
    const hours = windowMs / hourMs;
    return hours === 1 ? "an hour" : `${String(hours)} hours`;
  }
  const minutes = Math.round(windowMs / minuteMs);
  return minutes === 1 ? "a minute" : `${String(minutes)} minutes`;
}

/** What the owner confirms before a Restart may discard startup writes. */
export const computerRestartConfirmationText =
  "Restart saves files from a Computer that has started. If it never finished starting, files written while it was starting will be lost.";

/**
 * Files a Computer could not save, for the person who owns them: each is 2 GiB
 * or larger, cannot be read, or changed on both sides at once. When the Computer
 * itself failed to store some, `failed` counts those: it then refuses to sleep
 * or stop, because that save did not work. The names are that person's data; no
 * host may log them.
 */
export const computerUnsavedFilesSchema = /* @__PURE__ */ z.lazy(
  // Separate shapes rather than optional keys: the maintained OpenAPI generator
  // calls an exactly optional key required.
  (): z.ZodType<
    Omit<ComputerUnsavedFiles, "paths"> & { readonly paths: string[] }
  > => {
    const left = z.strictObject({
      /** The first ones by name; a folder ends in "/". */
      paths: z.array(z.string().min(1).max(1_024)).min(1).max(20),
      /** All of them, listed or not. */
      total: z.number().int().positive(),
    });
    const failed = left.extend({
      /** Those the Computer failed to store. Absent when none. */
      failed: z.number().int().positive(),
    });
    return z.union([left, failed]);
  },
);
export type ComputerUnsavedFiles = Readonly<{
  paths: readonly string[];
  total: number;
  failed?: number;
}>;

/** "a, b, c and 4 more", short enough for one sentence in a notice. */
export function computerUnsavedFilesText(files: ComputerUnsavedFiles): string {
  const named = files.paths
    .slice(0, 3)
    .map((path) => (path.length <= 160 ? path : `…${path.slice(-159)}`));
  const more = files.total - named.length;
  if (more > 0) return `${named.join(", ")} and ${String(more)} more`;
  const last = named.pop() ?? "";
  return named.length === 0 ? last : `${named.join(", ")} and ${last}`;
}

/** The sentences that name files, each with its form for a reader who may not list them. */
const unsavedSentences = {
  except: {
    lead: "Your files were saved, except: ",
    nameless: "Your files were saved, except some that could not be.",
  },
  lost: {
    lead: "These files were not saved: ",
    nameless: "Some files were not saved.",
  },
  gone: {
    lead: "These files could not be saved when it last stopped and are gone: ",
    nameless:
      "Some files could not be saved when it last stopped and are gone.",
  },
  unplaced: {
    lead: "These files are saved, but could not be put on this Computer's disk, which may be full: ",
    nameless:
      "Some files are saved, but could not be put on this Computer's disk, which may be full.",
  },
} as const;

/** One sentence of a state's `reason` that names the files it is about. */
export function computerUnsavedSentence(
  kind: keyof typeof unsavedSentences,
  files: ComputerUnsavedFiles,
): string {
  return `${unsavedSentences[kind].lead}${computerUnsavedFilesText(files)}.`;
}

/** Opens every line Fungi adds to a command's stderr, so a reader can tell it apart. */
export const computerNotePrefix = "Note from Fungi";

/**
 * The same files as a count, where no name goes: a status line, a command's
 * output. A report says neither why a file was left nor whether an earlier
 * version is saved, so this claims no cause, no certain loss and no saved copy.
 * A save that failed keeps the Computer from sleeping, so those go when it ends
 * instead. `line` suits one row of a page, `short` a narrow window.
 */
export function computerUnsavedCountSentence(
  files: ComputerUnsavedFiles,
  form: "full" | "line" | "short" = "full",
): string {
  const one = files.total === 1;
  const count = `${String(files.total)} ${one ? "file" : "files"} can't be saved right now`;
  if (form === "short") return count;
  const risk = `may be lost when this Computer ${files.failed === undefined ? "sleeps" : "ends"}`;
  if (form === "line") return `${count} and ${risk}`;
  return `${count}. ${one ? "It" : "They"} ${risk}; ${one ? "an earlier saved version" : "earlier saved versions"} may come back`;
}

/**
 * A state's `reason` without file names. A name may hold any text, so all that
 * follows the first sentence naming files goes with it.
 */
export function computerReasonWithoutNames(reason: string): string {
  const first = Object.values(unsavedSentences)
    .map(({ lead, nameless }) => ({ at: reason.indexOf(lead), nameless }))
    .filter(({ at }) => at !== -1)
    .sort((left, right) => left.at - right.at)
    .at(0);
  return first === undefined
    ? reason
    : `${reason.slice(0, first.at)}${first.nameless}`;
}

/** One Computer size as a person reads it, before any host prices it. */
export const computerSizeCatalog = /* @__PURE__ */ Object.freeze({
  small: { label: "Small", vcpus: 2, memoryGib: 4 },
  default: { label: "Default", vcpus: 4, memoryGib: 8 },
  large: { label: "Large", vcpus: 8, memoryGib: 16 },
} as const);

/** A Computer size id, chosen once at creation. */
export type ComputerSizeId = keyof typeof computerSizeCatalog;

/** The sizes in the order a person is offered them. */
export const computerSizeOrder = ["small", "default", "large"] as const;

/** "2 vCPU, 4 GiB". */
export function computerSizeResourcesText(size: ComputerSizeId): string {
  const { vcpus, memoryGib } = computerSizeCatalog[size];
  return `${String(vcpus)} vCPU, ${String(memoryGib)} GiB`;
}

/**
 * What a person chooses to create a Computer: an optional name (the host
 * names a blank one), a size, and whether it starts with internet access.
 * Tourtois's Settings form and Shed's New Computer form both read this one
 * schema.
 */
export const computerCreateInputSchema = /* @__PURE__ */ (() =>
  z.object({
    name: z.string().trim().max(256, "Use at most 256 characters.").optional(),
    size: z.enum(computerSizeOrder),
    internet: z.boolean(),
    /** One identity per submit, so a repeated request creates one Computer. */
    requestId: z.string().min(1).max(256),
  }))();
/** What a person chose when creating a Computer. */
export type ComputerCreateInput = z.output<typeof computerCreateInputSchema>;

/** One size a host offers, with its hourly price when the host bills for it. */
export const computerSizeOfferSchema = /* @__PURE__ */ (() =>
  z.strictObject({
    id: z.enum(computerSizeOrder),
    /** US dollars per hour awake; null where the host does not bill. */
    hourlyUsd: z.number().nonnegative().nullable(),
  }))();
/** One size a host offers. */
export type ComputerSizeHostOffer = z.output<typeof computerSizeOfferSchema>;

/** Why the Team cannot pay for a new Computer, and where to add credit. */
export const computerCreditNeedSchema = /* @__PURE__ */ (() =>
  z.strictObject({
    message: z.string().min(1).max(1_024),
    billingUrl: z.url({ protocol: /^https?$/ }),
  }))();
export type ComputerCreditNeed = z.output<typeof computerCreditNeedSchema>;

/** Why a host refused to create a Computer, in words a person can act on. */
export const computerCreateOutcomeSchema = /* @__PURE__ */ (() =>
  z.union([
    z.strictObject({
      kind: z.literal("created"),
      computer: z.strictObject({
        computerId: z.string().min(1),
        name: z.string().min(1),
        size: z.enum(computerSizeOrder),
      }),
    }),
    z.strictObject({
      kind: z.literal("refused"),
      cause: z.enum([
        "funding_required",
        "limit_reached",
        "name_taken",
        "not_allowed",
        "invalid",
        "unavailable",
      ]),
      /** The host's own plain sentence naming the cause. */
      message: z.string().min(1).max(500),
    }),
  ]))();
/** The host's answer to a create request. */
export type ComputerCreateOutcome = z.output<
  typeof computerCreateOutcomeSchema
>;
