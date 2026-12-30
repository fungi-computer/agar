import { restoringAppError } from "./internal/app-error-restore.js";
import * as z from "zod";
import { defineCapability, type CapabilityContract } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";

const name = z
  .string()
  .max(96)
  .regex(/^[a-z][a-z-]*(?:\.[a-z][a-z-]*)+$/u, "Not a Settings action");

/**
 * One thing a Settings App can ask its host for, by name. Each host answers it
 * its own way, so an App never knows which host it runs on or where a request
 * goes.
 */
export type SettingsAction<Input = unknown, Output = unknown> = Readonly<{
  /** Such as `team.members`. */
  name: string;
  /** Whether it changes something; a host logs each change with App and person. */
  changes: boolean;
  /** What the App sends. A host refuses anything the schema does not name. */
  input: z.ZodType<Input>;
  /** What comes back. A host drops every field the schema does not name. */
  output: z.ZodType<Output>;
}>;

/** A read, however its host stores it: it changes nothing. */
export const settingsRead = <Input, Output>(
  name: string,
  input: z.ZodType<Input>,
  output: z.ZodType<Output>,
): SettingsAction<Input, Output> => ({ name, changes: false, input, output });

/**
 * A change. Its output never carries a new secret or a payment address: those
 * belong to a `SettingsQuestion`, which the host draws itself.
 */
export const settingsChange = <Input, Output>(
  name: string,
  input: z.ZodType<Input>,
  output: z.ZodType<Output>,
): SettingsAction<Input, Output> => ({ name, changes: true, input, output });

/**
 * A change only the host may make, in its own window and its own words: one
 * that shows a secret, costs money, signs in elsewhere or gives full access.
 * The window takes the place of the App's form. The App hands over what the
 * person pressed and hears how it ended.
 */
export type SettingsQuestion<Input = unknown> = Readonly<{
  /** Such as `team.transfer`. */
  name: string;
  /** What the App sends along. A host refuses anything the schema does not name. */
  input: z.ZodType<Input>;
  /**
   * What the App may know once it is done, such as an id and a name, never a
   * secret. A host drops everything else; null tells the App nothing.
   */
  result: z.ZodType | null;
}>;

/** A change the host asks the person about in its own window. */
export const settingsQuestion = <Input>(
  name: string,
  input: z.ZodType<Input>,
  result: z.ZodType | null = null,
): SettingsQuestion<Input> => ({ name, input, result });

/** For an action or a question that needs nothing. */
export const noInput = z.strictObject({});

/** Whose Settings these are, and what this person can do here. */
export const settingsDescriptionSchema = z.object({
  /** Whose Settings these are. */
  identity: z.object({
    /** The Team's name, or this Oyster's. */
    name: z.string(),
    /** What the pages call it. */
    scope: z.enum(["team", "oyster"]),
    /** The person's role; null when the host has no roles. */
    role: z.enum(["Owner", "Admin", "Member"]).nullable(),
  }),
  /** The actions this person can use; a page shows only what it can fill. */
  actions: z.array(name),
  /** The questions the host can ask this person. */
  questions: z.array(name),
});
/** Whose Settings these are, and what this person can do here. */
export type SettingsDescription = z.output<typeof settingsDescriptionSchema>;

/** The first thing an App asks; every host answers it. */
export const describeSettings = settingsRead(
  "settings.describe",
  noInput,
  settingsDescriptionSchema,
);

/** One action by name, with its input. */
export const settingsRequestSchema = z.strictObject({
  /** The action's name. */
  action: name,
  /** What the action's own schema takes. */
  input: z.json(),
  /** Repeating a change under the same id repeats its answer, not the change. */
  requestId: z.string().min(1).max(256).optional(),
});
/** One action by name, with its input. */
export type SettingsRequest = z.input<typeof settingsRequestSchema>;

/**
 * The host's answer. A refusal is an answer too: the host has already put it
 * in words, so an App never reads a host's own error format.
 */
export const settingsReplySchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), output: z.json() }),
  z.object({
    ok: z.literal(false),
    /** What kind of refusal, as an HTTP status. */
    status: z.number().int().min(400).max(599),
    /** Why, as the owner of the setting says it. */
    message: z.string().max(4_000),
    /** What the status means to the person, when that is too bare. */
    cause: z.string().max(4_000),
    /** The closed reason, for a page that handles one case itself. */
    code: z.string().max(256).optional(),
  }),
]);
/** The host's answer to one action. */
export type SettingsReply = z.output<typeof settingsReplySchema>;

/** One question by name, with its input. */
export const settingsAskSchema = z.strictObject({
  /** The question's name. */
  question: name,
  /** What the question's own schema takes. */
  input: z.json(),
});
/** One question by name, with its input. */
export type SettingsAsk = z.input<typeof settingsAskSchema>;

const reason = z.string().max(4_000);
/** How a question ended. */
export const settingsAnswerSchema = z.discriminatedUnion("outcome", [
  // The host made the change; `result` is what the page may know about it.
  z.object({ outcome: z.literal("done"), result: z.json().optional() }),
  // The person said no; nothing changed.
  z.object({ outcome: z.literal("cancelled") }),
  // The change was refused; nothing changed.
  z.object({
    outcome: z.literal("refused"),
    reason,
    code: z.string().max(256).optional(),
  }),
  // Nobody can say whether the change was saved.
  z.object({ outcome: z.literal("unconfirmed"), reason }),
]);
/** How a question ended. */
export type SettingsAnswer = z.output<typeof settingsAnswerSchema>;

/** Live handle on Settings, always as the person using this window. */
export type AppSettingsHandle = Readonly<{
  /** Run one action the host offers; anything else is refused. */
  perform(input: SettingsRequest): Promise<SettingsReply>;
  /** Have the host ask the person, in its own window, for a change only it may make. */
  ask(input: SettingsAsk): Promise<SettingsAnswer>;
}>;

/**
 * The whole of Settings, as the person using the App: full access that only an
 * owner approves. The host admits the window again on every call and applies
 * that person's own role.
 */
export const teamSettings: CapabilityContract<AppSettingsHandle> =
  defineCapability(
    "team.settings",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        perform: rpcMethod(rpcDataSchema(settingsReplySchema)),
        ask: rpcMethod(rpcDataSchema(settingsAnswerSchema)),
      }),
    ),
  );

/** An action the host refused; `message` says why. */
export class SettingsRefusal extends Error {
  /** What kind of refusal, as an HTTP status. */
  readonly status: number;
  /** The closed reason, for a page that handles one case itself. */
  readonly code: string | undefined;
  /** What the status means to the person, in plain words. */
  readonly statusCause: string;
  constructor(reply: Extract<SettingsReply, { ok: false }>) {
    super(reply.message);
    this.name = "SettingsRefusal";
    this.status = reply.status;
    this.code = reply.code;
    this.statusCause = reply.cause;
  }
}

/** What can go with one action. */
export type SettingsRunOptions = Readonly<{
  /** Repeating a change under the same id repeats its answer, not the change. */
  requestId?: string | undefined;
  /** Stops waiting for the answer; a change already sent may still happen. */
  signal?: AbortSignal | undefined;
}>;

/** Typed access to Settings, whichever host answers. */
export type SettingsClient = Readonly<{
  /** Run one action and check its answer; throws `SettingsRefusal`. */
  run<Input, Output>(
    action: SettingsAction<Input, Output>,
    input: Input,
    options?: SettingsRunOptions,
  ): Promise<Output>;
  /** Have the host ask the person; resolves once its window is closed. */
  ask<Input>(
    question: SettingsQuestion<Input>,
    input: Input,
  ): Promise<SettingsAnswer>;
}>;

/** Through text, so a field that is not set stays absent. */
const jsonOf = (text: string) => z.json().parse(JSON.parse(text));

/**
 * A typed client over a Settings handle. `handle` is read for every call,
 * because a changed permission replaces it.
 */
export function createSettingsClient(
  handle: () => AppSettingsHandle,
): SettingsClient {
  return {
    ask: (question, input) =>
      handle().ask({
        question: question.name,
        input: jsonOf(JSON.stringify(input)),
      }),
    run: async (action, input, { requestId, signal } = {}) => {
      signal?.throwIfAborted();
      const reply = await restoringAppError(() =>
        handle().perform({
          action: action.name,
          input: jsonOf(JSON.stringify(input)),
          ...(requestId !== undefined && { requestId }),
        }),
      );
      signal?.throwIfAborted();
      if (!reply.ok) throw new SettingsRefusal(reply);
      return action.output.parse(reply.output);
    },
  };
}

/**
 * Said wherever a channel is created or its access is chosen. Here, not beside
 * the channel contract, so a page that only warns does not load that.
 */
export const OUTSIDE_INSTRUCTIONS_NOTICE =
  "Visitors may learn what is written in this Agent's instructions. Keep secrets out of them.";
