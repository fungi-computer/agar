export { appOpenRequestSchema } from "./internal/app-open-request.js";
import * as z from "zod";
import { parseJsonValue } from "@fungi.computer/whistle/wire";
import type {
  WhistleCommandKey,
  WhistleJsonValue,
} from "@fungi.computer/whistle";
import { defineCapability } from "./capabilities.js";
import { appCallInputMaxBytes } from "./internal/app-body-limit.js";
import {
  rpcHandleSchema,
  rpcVoid,
  rpcMethod,
  rpcDataSchema,
} from "./internal/rpc-contract.js";
import * as Schema from "effect/Schema";
import type {
  CapabilityContract,
  CapabilityDirectory,
} from "./capabilities.js";

/**
 * The most one App backend call may send, and answer with. Both hosts refuse
 * above it, so an App that works on one works on the other.
 */
export const appBackendCallMaxBytes = 1024 * 1024;

/** A recipient App decides how to present this request; opening never sends it. */
export const appIntentSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("compose"),
    text: Schema.String.pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.check(Schema.isMaxLength(2_000)),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("navigate"),
    params: Schema.Array(
      Schema.Struct({
        key: Schema.String.pipe(
          Schema.check(Schema.isMinLength(1)),
          Schema.check(Schema.isMaxLength(64)),
        ),
        value: Schema.String.pipe(Schema.check(Schema.isMaxLength(1_024))),
      }),
    ).pipe(Schema.check(Schema.isMaxLength(16))),
  }),
]);
/** A presentation request whose recipient owns the resulting view. */
export type AppIntent = Schema.Schema.Type<typeof appIntentSchema>;
/** The navigate form of an App intent, whose params a role contract defines. */
export type AppNavigateIntent = Extract<AppIntent, { kind: "navigate" }>;

/** The bounded role name shared by opening and role lookup. */
export const appRoleNameSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.check(Schema.isMaxLength(80)),
);

const appOpenAppIdSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.check(Schema.isMaxLength(128)),
);
const roleTarget = Schema.Struct({ role: appRoleNameSchema });
const appTarget = Schema.Struct({ appId: appOpenAppIdSchema });
/** A recipient identity, without authority to submit or perform an action. */
export const appOpenTargetSchema = Schema.Union([roleTarget, appTarget], {
  mode: "oneOf",
});
/** A host-owned semantic command for presenting an App. */
export const appOpenCommand: WhistleCommandKey = Object.freeze({
  namespace: "host-apps",
  id: "open",
});
/** A host-owned semantic command for presenting a location in the files role. */
export const appOpenFileCommand: WhistleCommandKey = Object.freeze({
  namespace: "host-apps",
  id: "open-file",
});

/** Exactly one recipient and a bounded presentation intent. */
export const appOpenInputSchema = Schema.Union(
  [
    Schema.Struct({
      ...roleTarget.fields,
      intent: appIntentSchema,
    }),
    Schema.Struct({
      ...appTarget.fields,
      intent: appIntentSchema,
    }),
  ],
  { mode: "oneOf" },
);
/** The App-facing request; callers cannot assign host provenance. */
export type AppOpenInput = Schema.Schema.Type<typeof appOpenInputSchema>;
/** Who asked for an open. Only a person's own may come in front. */
export type AppOpenAsker = "person" | "agent";
/**
 * A presentation as the shell receives it: its host always says who asked.
 * `askedBy` is its own field so a shell built before it keeps working: that
 * shell copies `origin` into the launch, where only "agent" is accepted.
 */
export type AttributedAppOpen = AppOpenPresentation &
  Readonly<{ askedBy: AppOpenAsker }>;
/** Host-only presentation metadata, assigned by native command execution. */
export type AppOpenPresentation = AppOpenInput & Readonly<{ origin?: "agent" }>;

/** The App the Team chose for a role, as the host's role routing resolves it; a null name is an unnamed App. */
export const appRoleChoiceSchema = z
  .strictObject({ displayName: z.string().min(1).max(80).nullable() })
  .nullable();
/** The Team's chosen App label for a role, or no installed choice. */
export type AppRoleChoice = z.output<typeof appRoleChoiceSchema>;

/** The opening capability exposed to an App; no host provenance is accepted. */
export type AppOpenCapability = Readonly<{
  /** Deliver a bounded presentation intent; never send a composed message. */
  open(input: AppOpenInput): Promise<void>;
  /** Resolve the shell's current role choice without opening it. */
  role(role: string): Promise<AppRoleChoice>;
}>;

/** The shell a host delivers attributed presentations to. */
export type AppOpenDestination = Readonly<{
  /** Receive the bounded presentation with who it is for. */
  open(input: AttributedAppOpen): Promise<void>;
  /** Resolve the shell's current installed role choice. */
  role: AppOpenCapability["role"];
}>;

/** The host-only shell port; never expose it as an App RPC capability. */
export type AppOpenRouting = Readonly<{
  /** Deliver host-assigned provenance with the bounded presentation. */
  open(input: AppOpenPresentation): Promise<void>;
  /** Resolve the shell's current installed role choice. */
  role: AppOpenCapability["role"];
}>;

/**
 * Open the Team's chosen App for a role with a bounded presentation intent.
 * `role` answers which App that open would reach (null when none fills it),
 * so a caller can name or hide its entry without hard-coding another App.
 */
export const appsOpen: CapabilityContract<AppOpenCapability> = defineCapability(
  "apps.open",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      open: rpcVoid,
      role: rpcMethod(rpcDataSchema(appRoleChoiceSchema)),
    }),
  ),
);

/** Present an App through the caller's already admitted opening capability. */
export const openApp = (directory: CapabilityDirectory, input: AppOpenInput) =>
  directory.require(appsOpen).open(input);

/** The UTF-8 byte limit of one declared cross-App method input. */
export { appCallInputMaxBytes };

/** Call a declared method of another App as the signed-in member. Caller grants never travel. */
export const appsCall: CapabilityContract<{
  /** The input is JSON text, as with app.methods; the result is decoded owned JSON. */
  call(appId: string, method: string, input: string): Promise<WhistleJsonValue>;
}> = defineCapability(
  "apps.call",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      call: rpcMethod(
        rpcDataSchema(z.unknown().transform((value) => parseJsonValue(value))),
      ),
    }),
  ),
);
