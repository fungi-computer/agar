import * as z from "zod";
import { computerUnsavedFilesSchema } from "../computer-contracts.js";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const one = z.strictObject({ computerId: id });
const size = z.enum(["small", "default", "large"]);
const enabled = z.object({ enabled: z.boolean() });
const switchInput = z.strictObject({ computerId: id, enabled: z.boolean() });
const done = z.object({});
const runtimeId = z.string().min(1).max(128);
/** Files it can't save: stopping it would lose them, so it still runs. */
const losesFiles = {
  kind: z.literal("loses-files"),
  unsavedFiles: computerUnsavedFilesSchema,
  /** Sent back to lose exactly these files. */
  confirmation: z.string(),
  /** The files changed after somebody agreed to lose them. */
  repeated: z.boolean(),
};
/** The `confirmation` a person agreed to; it covers the files it came with. */
const losingFiles = z.string().min(1).max(128);
/** After a `repeated` answer: anything else that can't be saved, too. */
const losingOthers = z.literal(true).optional();
const person = z.object({ id: z.string(), name: z.string() });

const computer = z.object({
  computerId: z.string(),
  name: z.string(),
  size,
  createdAt: z.number(),
  updatedAt: z.number(),
  /** Present while it is being deleted, with the cause once it is stuck. */
  deleting: z.object({ problem: z.string().optional() }).optional(),
});

/** A program's name on its Computer. */
const program = z.string().min(1).max(32);
const programInput = z.strictObject({ computerId: id, name: program });

/** Who, beyond its creator and the Team's owners, may run commands on it. */
const access = z.object({
  /** Whether this person may change the list. */
  canManage: z.boolean(),
  members: z.array(person),
  agents: z.array(person),
  /** Who could still be added; empty for someone who may not change it. */
  addable: z.object({ members: z.array(person), agents: z.array(person) }),
  /** The Computer has not applied the last change yet. */
  applying: z.boolean(),
});

/** What the Computers page reads and changes. */
export const computersActions = {
  /** One page of the Team's Computers. */
  list: settingsRead(
    "computers.list",
    z.strictObject({ offset: z.number().int().nonnegative() }),
    z.object({
      computers: z.array(computer),
      nextOffset: z.number().nullable(),
    }),
  ),
  /** What an hour of each size costs, or null when this host does not bill. */
  prices: settingsRead(
    "computers.prices",
    noInput,
    z.object({ hourly: z.record(size, z.string()).nullable() }),
  ),
  /** Why a new Computer can't be paid for, or null when it can. */
  credit: settingsRead(
    "computers.credit",
    noInput,
    z.object({ missing: z.string().nullable() }),
  ),
  /** Whether outside internet access is allowed at all. */
  internetPolicy: settingsRead(
    "computers.internet-policy",
    noInput,
    z.object({
      status: z.enum(["enabled", "globally-disabled", "team-disabled"]),
    }),
  ),
  create: settingsChange(
    "computers.create",
    z.strictObject({ name: z.string().min(1).max(256).optional(), size }),
    z.object({ computer }),
  ),
  /** Whether it runs; reading never wakes it. */
  state: settingsRead(
    "computers.state",
    one,
    z.object({
      state: z.enum([
        "running",
        "sleeping",
        "starting",
        "queued",
        "start_failed",
      ]),
      runtimeId: z.string().optional(),
      unresponsive: z.boolean().optional(),
      reason: z.string().optional(),
      /** At risk while it runs, gone once it sleeps. */
      unsavedFiles: computerUnsavedFilesSchema.optional(),
      position: z.number().optional(),
    }),
  ),
  start: settingsChange("computers.start", one, done),
  /** Save it and stop it. It is asked first when files would be lost. */
  stop: settingsChange(
    "computers.stop",
    z.strictObject({
      computerId: id,
      agreed: z
        .strictObject({ runtimeId, losingFiles, losingOthers })
        .optional(),
    }),
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("stopped") }),
      z.object({ ...losesFiles, runtimeId }),
    ]),
  ),
  /** Save it and restart it. It is asked first when changes would be lost. */
  restart: settingsChange(
    "computers.restart",
    z.strictObject({
      computerId: id,
      runtimeId,
      /** After an `unsaved` answer: lose every change since the last save. */
      withoutSaving: z.literal(true).optional(),
      losingFiles: losingFiles.optional(),
      losingOthers,
    }),
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("requested") }),
      /** Nothing could be saved; null when no earlier save is recorded. */
      z.object({
        kind: z.literal("unsaved"),
        lastSavedAt: z.number().nullable(),
      }),
      z.object(losesFiles),
    ]),
  ),
  internetAccess: settingsRead("computers.internet-access", one, enabled),
  setInternetAccess: settingsChange(
    "computers.set-internet-access",
    switchInput,
    enabled,
  ),
  keepAwake: settingsRead("computers.keep-awake", one, enabled),
  setKeepAwake: settingsChange(
    "computers.set-keep-awake",
    switchInput,
    enabled,
  ),
  /** The Computer that new Apps use, on a host whose owner chooses it. */
  appsComputer: settingsRead(
    "computers.apps-computer",
    noInput,
    z.object({ computerId: z.string().nullable() }),
  ),
  setAppsComputer: settingsChange(
    "computers.set-apps-computer",
    one,
    z.object({ computer }),
  ),
  /** Machines that members attached themselves. */
  machines: settingsRead(
    "computers.machines",
    one,
    z.object({
      machines: z.array(
        z.object({
          machineId: z.string(),
          name: z.string().nullable(),
          folder: z.string().nullable(),
          online: z.boolean(),
          /** Only the person who attached it may detach it. */
          detachable: z.boolean(),
          /** Why the folder can't be saved for now; the host keeps trying. */
          saveProblem: z.string().nullable(),
        }),
      ),
    }),
  ),
  detachMachine: settingsChange(
    "computers.detach-machine",
    z.strictObject({ computerId: id, machineId: id }),
    done,
  ),
  /**
   * The programs that start with the Computer. A sleeping one stays asleep,
   * but a read of a running one keeps it awake a little longer.
   */
  programs: settingsRead(
    "computers.programs",
    one,
    z.object({
      programs: z.array(
        z.object({
          name: z.string(),
          command: z.string(),
          port: z.number().optional(),
          enabled: z.boolean(),
          addedBy: z.enum(["agent", "person"]),
          state: z.enum(["up", "restarting", "down", "asleep"]),
        }),
      ),
    }),
  ),
  programOutput: settingsRead(
    "computers.program-output",
    programInput,
    z.object({ lines: z.array(z.string()), truncated: z.boolean() }),
  ),
  changeProgram: settingsChange(
    "computers.change-program",
    z.strictObject({
      computerId: id,
      name: program,
      change: z.enum(["stop", "start", "restart", "remove"]),
    }),
    z.object({
      /**
       * A removal the running Computer could not apply: the program is off the
       * list, but its running copy may keep running, or restart, until that
       * Computer next restarts.
       */
      stillRunning: z
        .object({
          reason: z.enum([
            "unreachable",
            "refused",
            "missing",
            "timeout",
            "stuck",
            "other",
          ]),
          ref: z.string().optional(),
        })
        .optional(),
    }),
  ),
  commandAccess: settingsRead("computers.command-access", one, access),
  /** Allow or stop one member or Agent running commands on it. */
  setCommandAccess: settingsChange(
    "computers.set-command-access",
    z.strictObject({
      computerId: id,
      kind: z.enum(["member", "agent"]),
      id,
      allowed: z.boolean(),
      /** One per press, so a repeat changes nothing twice. */
      requestId: id,
    }),
    done,
  ),
  /** Delete a Computer and erase its files. */
  delete: settingsQuestion("computers.delete", one),
};
