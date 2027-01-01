import type * as Schema from "effect/Schema";
import * as z from "zod";
import type { GillCall, GillReply, ResultRow } from "@fungi.computer/gills";
import type { AppBackendGill, AppSurfaceGill } from "./gills.js";
export type { AppBackendGill } from "./gills.js";
import {
  backgroundSyncAllowed,
  parseAppMethodCallContext,
  isAppApiMethodName,
  type AppMethodCallContext,
  appApiReservedMethodNames,
} from "@fungi.computer/puffball/app-method-runtime";
import type { AppApi, AppCapabilityId } from "@fungi.computer/puffball";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import { pendingSchema, type Pending } from "./pending.js";
import {
  appRegionEventSchema,
  appRegionReplySchema,
  type AppRegionEvent,
  type AppRegionReply,
} from "@fungi.computer/puffball/app-method-runtime";
import {
  AppMethodFault,
  AppMethodRefusal,
  maxAppMethodRefusalMessage,
  appMethodRefusedReplySchema,
  unstatedRefusal,
  type AppMethodReply,
} from "./method-refusal.js";

export { AppMethodFault, AppMethodRefusal, unstatedRefusal };
export { pending, pendingSchema, type Pending } from "./pending.js";
export type {
  AppRegionEvent,
  AppRegionReply,
} from "@fungi.computer/puffball/app-method-runtime";

/** Existing generated App method reply ceiling, shared by the definition and host. */
export const MAX_APP_REPLY_BYTES = 240 * 1024;

/** The supervisor-only entry a `region` backend's events arrive through. */
const regionEntry = "onRegion";

/**
 * A `region` backend's one event handler. A connect carries the host-stamped
 * caller; messages, closes and alarms carry none. The reply is bounded.
 */
export type AppRegionHandler<Context = void> = (
  event: AppRegionEvent,
  context: Context,
) => Promise<AppRegionReply>;

/** EVENTS.emit acknowledges delivery with native void, not a JSON value. */
export const appEventEmitResultSchema = /* @__PURE__ */ z.undefined();

/** App-originated Session send refusal; retry advice is a duration, not a timestamp. */
export const appSendBudgetRefusalSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.literal("send_budget_exceeded"),
    retryAfterMs: z.number().int().min(1).max(60_000),
  }),
);
/** A declined Session send, with how long to wait before retrying. */
export type AppSendBudgetRefusal = z.output<typeof appSendBudgetRefusalSchema>;

/** The longest approval label; a card title "Allow <App> to <label>?" must fit a prompt. */
export const approvalLabelLimit = 48;
const approvalLabelPattern = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}.!?]{1,48}$/u;

/** Characters that hide text, reorder it or start a new line. */
const hiddenInLine =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** More marks than this on one letter is no language, only a way over other lines. */
const stackedMarks = /\p{M}{5,}/u;

const summaryLimit = 200;
const factLabelLimit = 32;
const factValueLimit = 160;
const factLimit = 4;

/** One line of plain text a person reads; refined here so JSON Schema stays portable. */
const plainLine = (limit: number) =>
  z
    .string()
    .min(1)
    .max(limit)
    .refine(
      (text) =>
        text.search(hiddenInLine) === -1 &&
        text.search(stackedMarks) === -1 &&
        text.trim() !== "",
      "One line of plain text",
    );

/**
 * The App's own words on an approval card: one sentence saying what will
 * happen, and at most four labelled facts. A host shows them as the App's,
 * as plain text, and keeps the complete input under Details.
 */
export const appApprovalSummarySchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    summary: plainLine(summaryLimit),
    facts: z
      .array(
        z.strictObject({
          label: plainLine(factLabelLimit),
          value: plainLine(factValueLimit),
        }),
      )
      .max(factLimit),
  }),
);
/** An App's words for one approval card. */
export type AppApprovalSummary = z.output<typeof appApprovalSummarySchema>;

/**
 * What a write's precheck answers: the write can work, with the words for its
 * card and its price when the App has them, or why it cannot. Use it as the precheck's
 * `output`.
 */
export const appPrecheckResultSchema = /* @__PURE__ */ z.lazy(() =>
  z.union([
    z.strictObject({
      ok: z.literal(true),
      approval: appApprovalSummarySchema.optional(),
      /** What the write will cost the Team, when the App can price it. */
      priceMilliunits: z.number().int().nonnegative().optional(),
    }),
    z.strictObject({
      ok: z.literal(false),
      reason: z.string().min(1).max(300),
    }),
  ]),
);
/** What a write's precheck answers. */
export type AppPrecheckResult = z.output<typeof appPrecheckResultSchema>;

/** One line within its bound; a long value keeps its beginning and its end. */
function fittedLine(text: string, limit: number): string {
  const line = text
    .replace(hiddenInLine, " ")
    .replace(/(\p{M}{4})\p{M}+/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
  if (line.length <= limit) return line;
  const head = Math.ceil((limit - 1) / 2);
  return `${line.slice(0, head).toWellFormed()}…${line.slice(head + 1 - limit).toWellFormed()}`;
}

/**
 * The precheck answer that puts words on the approval card. Values that are
 * long or have several lines are made one line and shortened in the middle, so
 * a file name or a prompt never costs the whole summary; the person still has
 * the complete input under Details. A fact with no value is left out, and only
 * the first four are kept.
 */
export function appApproval(
  summary: string,
  facts: readonly Readonly<{ label: string; value: string | undefined }>[] = [],
): Extract<AppPrecheckResult, { ok: true }> {
  const sentence = fittedLine(summary, summaryLimit);
  if (sentence === "") return { ok: true };
  return {
    ok: true,
    approval: {
      summary: sentence,
      facts: facts
        .map(({ label, value }) => ({
          label: fittedLine(label, factLabelLimit),
          value: fittedLine(value ?? "", factValueLimit),
        }))
        .filter(({ label, value }) => label !== "" && value !== "")
        .slice(0, factLimit),
    },
  };
}

/** A method's schemas own both its TypeScript contract and JSON boundary. */
export type MethodPolicy = Readonly<{
  description: string;
  effect: "read" | "write" | "external";
  requires: readonly AppCapabilityId[];
  /** Omit this method from Workflow and tool discovery; direct calls keep their validators. */
  hidden?: true;
  /**
   * A write names a hidden read method of this App. The Hub calls it with the
   * write's input before staging an approval, so a call that cannot succeed is
   * refused in plain words instead of being put in front of a person. Its
   * answer may also say, in the App's words, what the card shows: see
   * {@link appPrecheckResultSchema} and {@link appApproval}.
   */
  precheck?: string;
  /**
   * The one read the Hub starts as soon as a shell's lease is prepared, so its
   * answer is ready when the shell first asks. At most one per backend, and
   * only a read with an empty input.
   */
  firstRead?: true;
  /**
   * A write that may run beside the App's reads and its other calls that say so,
   * instead of alone. The author promises that it saves in one transaction at
   * the end, which refuses when something it was built on has moved; see "Calls
   * beside other calls" in the overview.
   */
  runsBeside?: true;
  /** What a person reads when this write needs their approval: one short phrase such as "Save a file on your Computer". `description` stays for the Agent. */
  label?: string;
  /** Allow the shared Pending result while this method is still working. */
  pending?: true;
  /** Past tense for timelines ("made", "wrote"); the row itself comes from {@link MethodPresentation}. */
  present?: Readonly<{ verb: string }>;
}>;

/** Decodes and bounds result rows; see `resultRows` in `@fungi.computer/agar/method-presentation`. */
export type ResultRowCodec = Readonly<{
  /** Check one projected row against the shared row's bounds; throws when it breaks them. */
  decode: (row: ResultRow) => ResultRow;
  /** Canonical row grammar, projected to JSON only during declaration builds. */
  schema: Schema.Schema<ResultRow>;
}>;

/**
 * How a finished call reads to a person: a pure projection run in the App
 * backend. `rows` is `resultRows` from
 * `@fungi.computer/agar/method-presentation`; only a backend that presents
 * imports it, so one without presentations carries no row decoder.
 */
export type MethodPresentation<I, O> = Readonly<{
  /** Past tense for timelines: "made", "wrote", "pushed". */
  verb: string;
  /** Pure: one finished call to the row a person reads. */
  row: (call: Readonly<{ input: I; output: O }>) => ResultRow;
  /** The shared row codec, `resultRows`. */
  rows: ResultRowCodec;
}>;

/** Name of the generated, hidden read method that projects a finished call into its row. */
export const presentMethodName = "present";

/** Prepared method export consumed by the backend and its build. */
export type AppBackendMethod<Context = void> = Readonly<{
  policy: MethodPolicy;
  input: z.ZodType;
  output: z.ZodType | Schema.Schema<ResultRow>;
  /** Parse a recorded call against this method's schemas and project its row. */
  present?: (input: WhistleJsonValue, output: WhistleJsonValue) => ResultRow;
  /** Canonical row grammar, present exactly when `present` is. */
  presentRow?: Schema.Schema<ResultRow>;
  /** Parse the raw input, run the handler, and return its JSON result. */
  call: (
    input: WhistleJsonValue,
    context: Context,
    caller: AppMethodCallContext,
  ) => Promise<WhistleJsonValue>;
}>;

/** The prepared methods of one backend, keyed by their public names. */
export type AppBackendMethods<Context = void> = Readonly<
  Record<string, AppBackendMethod<Context>>
>;

/** Define a typed method once; neither discovery nor builds execute its handler. */
export function defineAppMethod<
  I extends z.ZodType,
  O extends z.ZodType,
  Context = void,
>(
  method: Omit<MethodPolicy, "present"> & {
    input: I;
    output: O;
    present?: MethodPresentation<z.output<I>, z.output<O>>;
  } & (
      | {
          pending: true;
          handler: (
            input: z.output<I>,
            context: Context,
            caller: AppMethodCallContext,
          ) => z.input<O> | Pending | Promise<z.input<O> | Pending>;
        }
      | {
          pending?: undefined;
          handler: (
            input: z.output<I>,
            context: Context,
            caller: AppMethodCallContext,
          ) => z.input<O> | Promise<z.input<O>>;
        }
    ),
): AppBackendMethod<Context> & Readonly<{ output: z.ZodType }> {
  const output =
    method.pending === true
      ? z.union([method.output, pendingSchema])
      : method.output;
  let policy: MethodPolicy = {
    description: method.description,
    effect: method.effect,
    requires: Object.freeze([...method.requires]),
  };
  if (method.pending === true) policy = { ...policy, pending: true };
  if (method.hidden === true) policy = { ...policy, hidden: true };
  if (method.precheck !== undefined)
    policy = { ...policy, precheck: method.precheck };
  if (method.firstRead === true) {
    if (method.effect !== "read")
      throw new Error("An App first read must be a read method");
    if (method.hidden === true || method.precheck !== undefined)
      throw new Error("An App first read is a visible read, not a precheck");
    const input = z.toJSONSchema(method.input, { io: "input" });
    if (
      Object.keys(input.properties ?? {}).length > 0 ||
      (input.required ?? []).length > 0
    )
      throw new Error("An App first read takes no input");
    policy = { ...policy, firstRead: true };
  }
  if (method.runsBeside === true) {
    if (method.effect !== "write")
      throw new Error("Only an App write declares that it runs beside others");
    policy = { ...policy, runsBeside: true };
  }
  if (method.label !== undefined) {
    if (!approvalLabelPattern.test(method.label))
      throw new Error(
        `App method label must be one short phrase of at most ${String(approvalLabelLimit)} characters with no sentence punctuation: ${method.label}`,
      );
    policy = { ...policy, label: method.label };
  }
  const call: AppBackendMethod<Context>["call"] = async (
    rawInput,
    context,
    rawCaller,
  ) => {
    const caller = parseAppMethodCallContext(rawCaller);
    const parsed = method.input.safeParse(rawInput);
    if (!parsed.success)
      throw new AppMethodRefusal("invalid", wrongInput(parsed.error));
    const result = await method.handler(parsed.data, context, caller);
    return z.json().parse(output.parse(result));
  };
  const presentation = method.present;
  if (presentation === undefined)
    return Object.freeze({
      policy: Object.freeze(policy),
      input: method.input,
      output,
      call,
    });
  policy = { ...policy, present: Object.freeze({ verb: presentation.verb }) };
  return Object.freeze({
    policy: Object.freeze(policy),
    input: method.input,
    output,
    present: (rawInput: WhistleJsonValue, rawOutput: WhistleJsonValue) =>
      presentation.rows.decode(
        presentation.row({
          input: method.input.parse(rawInput),
          output: method.output.parse(rawOutput),
        }),
      ),
    presentRow: presentation.rows.schema,
    call,
  });
}

/** Typed backend export shared by a build and its runtime method admission. */
export type AppBackendClass = (abstract new (...args: never[]) => object) & {
  prototype: object;
};

/** A backend's full generated API: its declared methods, the facet
 * installer, and runtime dispatch by method name. */
export type AppBackendDefinition<Context = void> = Readonly<{
  methods: Readonly<Record<string, AppBackendMethod<Context>>>;
  /** Declared ordinary write method re-admitted for member background work. */
  sync?: Readonly<{ method: string }>;
  /** Generated, digest-covered views of declared read methods. */
  gills?: readonly (AppBackendGill | AppSurfaceGill)[];
  /** Run a declared projection through its source method. */
  gill: (
    input: GillCall,
    context: Context,
    caller: AppMethodCallContext,
  ) => Promise<GillReply>;
  /** Signed discovery metadata; listing never grants authority to execute. */
  toolFamily?: AppApi["toolFamily"];
  /** Event schemas are projected into the Release for host-side emit validation. */
  events?: Readonly<
    Record<string, Readonly<{ description: string; payload: z.ZodType }>>
  >;
  /** Install declared methods on the facet, retaining its exact constructor
   * type. Each installed method answers with an {@link AppMethodReply}. */
  implement: <C extends AppBackendClass>(implementation: C) => C;
  /** A `region` backend's one handler for supervisor-delivered events. */
  region?: AppRegionHandler<Context>;
  /** Look up a declared method by name and run its `call`, rejecting any
   * name that was not declared. A handler's {@link AppMethodRefusal} is
   * thrown to the caller unchanged. */
  call: (
    method: string,
    input: WhistleJsonValue,
    context: Context,
    caller: AppMethodCallContext,
  ) => Promise<WhistleJsonValue>;
}>;

/** Which fields of a call's input are wrong, for the person or Agent who sent it. */
function wrongInput(error: z.ZodError): string {
  const fields = error.issues.map(({ path, message }) =>
    path.length === 0 ? message : `${path.join(".")}: ${message}`,
  );
  return `The input is wrong. ${fields.join("; ")}`.slice(
    0,
    maxAppMethodRefusalMessage,
  );
}

/** The generated method RPC answers with a typed reply: a handler's
 * {@link AppMethodRefusal} crosses as a refusal, never as an execution failure. */
async function methodReply(
  call: Readonly<{
    app: string | undefined;
    method: string;
    caller: AppMethodCallContext;
  }>,
  run: () => Promise<WhistleJsonValue>,
): Promise<AppMethodReply> {
  try {
    return { kind: "ok", value: await run() };
  } catch (error) {
    if (!(error instanceof AppMethodRefusal)) throw error;
    const detail =
      error instanceof AppMethodFault
        ? error.detail
        : error.unstated
          ? "refused without a reason"
          : undefined;
    if (detail !== undefined) {
      const { scope } = call.caller;
      console.error(
        JSON.stringify({
          event: "app_method_fault",
          level: "error",
          app: call.app,
          method: call.method,
          // An Oyster has no Teams; its own name stands in.
          teamId: scope.kind === "team" ? scope.teamId : scope.tenant,
          detail,
        }),
      );
    }
    return appMethodRefusedReplySchema.parse({
      kind: "refused",
      code: error.code,
      message: error.message,
    });
  }
}

const presentInput = /* @__PURE__ */ z.strictObject({
  method: /* @__PURE__ */ z.string().min(1).max(80),
  input: /* @__PURE__ */ z.json(),
  output: /* @__PURE__ */ z.json(),
});

const generatedPresentMethods = /* @__PURE__ */ new WeakSet<object>();

/**
 * Methods that declare a presentation share one generated, hidden read method
 * that projects a recorded call into its row, so hosts reach it through the
 * ordinary method admission instead of a second invocation path.
 */
function withPresentation<Context>(all: AppBackendMethods<Context>) {
  // A backend rebuilt from another definition's methods regenerates its own.
  const methods = Object.fromEntries(
    Object.entries(all).filter(
      ([name, method]) =>
        name !== presentMethodName || !generatedPresentMethods.has(method),
    ),
  );
  const presenting = new Map(
    Object.entries(methods).filter(
      ([, method]) => method.present !== undefined,
    ),
  );
  const presentRow = [...presenting.values()][0]?.presentRow;
  if (presentRow === undefined) return methods;
  if (Object.hasOwn(methods, presentMethodName))
    throw new Error(`App backend method is reserved: ${presentMethodName}`);
  const present: AppBackendMethod<Context> = Object.freeze({
    policy: Object.freeze({
      description:
        "Project one finished call of a presenting method into its result row.",
      effect: "read" as const,
      requires: Object.freeze([]),
      hidden: true as const,
    }),
    input: presentInput,
    output: presentRow,
    call: (rawInput) =>
      Promise.resolve().then(() => {
        const request = presentInput.parse(rawInput);
        const row = presenting
          .get(request.method)
          ?.present?.(request.input, request.output);
        if (row === undefined)
          throw new Error(`Undeclared App presentation: ${request.method}`);
        return z.json().parse(row);
      }),
  });
  generatedPresentMethods.add(present);
  return { ...methods, [presentMethodName]: present };
}

/** Generate the API from the method exports; callers cannot supply a second catalog. */
export function defineAppBackend<Context = void>(
  options: Readonly<{
    /** The App's name, as a fault's log line gives it. */
    app?: string;
    methods: Readonly<Record<string, AppBackendMethod<Context>>>;
    events?: AppBackendDefinition<Context>["events"];
    gills?: readonly (AppBackendGill | AppSurfaceGill)[];
    sync?: AppBackendDefinition<Context>["sync"];
    toolFamily?: AppBackendDefinition<Context>["toolFamily"];
    region?: AppRegionHandler<Context>;
  }>,
): AppBackendDefinition<Context> {
  const declared = withPresentation(options.methods);
  const methods = new Map(Object.entries(declared));
  for (const name of methods.keys())
    if (!isAppApiMethodName(name))
      throw new Error(`Invalid App backend method name: ${name}`);
  for (const [name, method] of methods) {
    const { precheck } = method.policy;
    if (precheck === undefined) continue;
    const target = methods.get(precheck);
    if (method.policy.effect !== "write")
      throw new Error(
        `App method ${name} declares a precheck but is not a write`,
      );
    if (target?.policy.effect !== "read" || target.policy.hidden !== true)
      throw new Error(
        `App method ${name} precheck ${precheck} must be a hidden read method`,
      );
  }
  const firstReads = [...methods].filter(
    ([, method]) => method.policy.firstRead === true,
  );
  if (firstReads.length > 1)
    throw new Error(
      `An App declares one first read, not ${firstReads.map(([name]) => name).join(", ")}`,
    );
  if (
    !backgroundSyncAllowed(
      {
        methods: Object.fromEntries(
          [...methods].map(([name, method]) => [name, method.policy]),
        ),
      },
      options.sync,
    )
  )
    throw new Error(
      "Background continuation must be a declared write covering all write requirements",
    );
  const call = async (
    name: string,
    input: WhistleJsonValue,
    context: Context,
    caller: AppMethodCallContext,
  ) => {
    const method = methods.get(name);
    if (!method) throw new Error(`Undeclared App backend method: ${name}`);
    return method.call(input, context, caller);
  };
  const gills = new Map<string, AppBackendGill>();
  const gillIds = new Set<string>();
  for (const view of options.gills ?? []) {
    if (gillIds.has(view.declaration.id))
      throw new Error(`Duplicate App Gill: ${view.declaration.id}`);
    gillIds.add(view.declaration.id);
    if ("call" in view) gills.set(view.declaration.id, view);
  }
  const gill = async (
    raw: GillCall,
    context: Context,
    caller: AppMethodCallContext,
  ): Promise<GillReply> => {
    const first = gills.values().next().value;
    if (first === undefined) throw new Error("Undeclared App Gill row read");
    const selection = first.parseCall(raw);
    const view = gills.get(selection.id);
    if (!view) throw new Error(`Undeclared App Gill row read: ${selection.id}`);
    const method = methods.get(view.declaration.source);
    if (method?.policy.effect !== "read")
      throw new Error(
        `App Gill source must be a declared read method: ${view.declaration.source}`,
      );
    return view.call(selection, async (name, input, kind) => {
      const source = methods.get(name);
      if (source?.policy.effect !== "read")
        throw new Error(
          kind === "options"
            ? "Gill options source must be a declared read method"
            : `App Gill source must be a declared read method: ${name}`,
        );
      return source.call(input, context, caller);
    });
  };
  let definition: AppBackendDefinition<Context> = {
    methods: Object.freeze({ ...declared }),
    implement: <C extends AppBackendClass>(implementation: C): C => {
      const members = new Map<string, PropertyDescriptor>();
      let prototype: object | null = implementation.prototype;
      while (prototype !== null && prototype !== Object.prototype) {
        for (const [name, descriptor] of Object.entries(
          Object.getOwnPropertyDescriptors(prototype),
        )) {
          if (!members.has(name)) members.set(name, descriptor);
        }
        prototype = Reflect.getPrototypeOf(prototype);
      }
      const allowed = new Set<string>([
        ...appApiReservedMethodNames.intrinsic,
        ...appApiReservedMethodNames.lifecycle,
      ]);
      for (const [name, descriptor] of members) {
        if (descriptor.get !== undefined || descriptor.set !== undefined)
          throw new Error(`App backend accessor unavailable: ${name}`);
        if (methods.has(name))
          throw new Error(`App backend method must be generated: ${name}`);
        if (
          allowed.has(name) &&
          (name === "constructor" ||
            z.function().safeParse(descriptor.value).success)
        )
          continue;
        throw new Error(`Undeclared App backend method: ${name}`);
      }
      for (const name of methods.keys())
        Object.defineProperty(implementation.prototype, name, {
          value: function (
            this: Context,
            input: WhistleJsonValue,
            caller: AppMethodCallContext,
          ) {
            return methodReply({ app: options.app, method: name, caller }, () =>
              definition.call(name, input, this, caller),
            );
          },
        });
      if (gills.size > 0)
        Object.defineProperty(implementation.prototype, "gill", {
          value: function (
            this: Context,
            input: GillCall,
            caller: AppMethodCallContext,
          ) {
            return definition.gill(input, this, caller);
          },
        });
      const region = options.region;
      if (region !== undefined)
        Object.defineProperty(implementation.prototype, regionEntry, {
          value: async function (this: Context, raw: unknown) {
            const event = appRegionEventSchema.parse(raw);
            return appRegionReplySchema.parse(await region(event, this));
          },
        });
      return implementation;
    },
    call,
    gill,
  };
  if (options.sync !== undefined)
    definition = { ...definition, sync: Object.freeze({ ...options.sync }) };
  if (options.gills !== undefined)
    definition = { ...definition, gills: Object.freeze([...options.gills]) };
  if (options.events !== undefined)
    definition = {
      ...definition,
      events: Object.freeze({ ...options.events }),
    };
  if (options.toolFamily !== undefined)
    definition = {
      ...definition,
      toolFamily: Object.freeze({ ...options.toolFamily }),
    };
  if (options.region !== undefined)
    definition = { ...definition, region: options.region };
  return Object.freeze(definition);
}

/** App method names a hosted extension's backend serves. */
export const agentExtensionMethodNames = /* @__PURE__ */ Object.freeze({
  prompt: "agentExtensionPrompt",
  tools: "agentExtensionTools",
  call: "agentExtensionCall",
} as const);

const wireMethods = /* @__PURE__ */ new Set<string>(
  /* @__PURE__ */ Object.values(agentExtensionMethodNames),
);

/** The extension method family is a protocol, never a model-facing App tool. */
export function isAgentExtensionWireMethod(name: string): boolean {
  return wireMethods.has(name);
}

/** A Release whose API declares the whole family, with its effects, is an Agent extension. */
export function isAgentExtensionApi(
  api: Readonly<{
    methods: Readonly<Record<string, Readonly<{ effect: string }> | undefined>>;
  }>,
): boolean {
  return (
    api.methods[agentExtensionMethodNames.prompt]?.effect === "read" &&
    api.methods[agentExtensionMethodNames.tools]?.effect === "read" &&
    api.methods[agentExtensionMethodNames.call]?.effect === "write"
  );
}
