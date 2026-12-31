import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const time = z.number().nonnegative();
const done = z.object({});

/** One site a secret is bound to: an exact host, a path and its methods. */
const destination = z.object({
  host: z.string().min(1).max(253),
  pathPrefix: z.string().max(2048).optional(),
  methods: z
    .array(z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]))
    .min(1)
    .max(7),
});
const subject = z.object({
  kind: z.enum(["agent", "computer", "app", "team-key"]),
  id,
});
const named = z.array(z.object({ id, name: z.string() }));

/** One recorded use: who, where and how it went, never the value or the path. */
const use = z.object({
  subject: subject.nullable(),
  /** The site the request went to; null for a model call. */
  host: z.string().nullable(),
  method: z.string().nullable(),
  outcome: z.enum([
    "placed",
    "refused_destination",
    "refused_grant",
    "upstream_status",
    "failed",
  ]),
  status: z.number().nullable(),
  count: z.number().int().positive(),
  lastAt: time,
});

const defaultModel = z.strictObject({
  /** The platform's own models, or the keys stored here. */
  keySource: z.enum(["platform", "byok"]),
  model: z.string().max(512).nullable(),
});

/** A stored key or Fungi model, or null to inherit the host's default. */
const chosenModel = z
  .union([
    z.strictObject({
      keyId: id,
      provider: id,
      modelId: z.string().min(1).max(512),
    }),
    z.strictObject({
      provider: z.literal("@fungi"),
      modelId: z.string().min(1).max(512),
    }),
  ])
  .nullable();

/** What the Model keys page asks its host for. No value ever comes back. */
export const vaultActions = {
  /** Every stored key and credential, and who it could be shared with. */
  read: settingsRead(
    "vault.read",
    noInput,
    z.object({
      role: z.object({ manageTeam: z.boolean(), managePersonal: z.boolean() }),
      /** Stored values that a transcript can't hide yet; replacing one does. */
      coverage: z.discriminatedUnion("state", [
        z.object({ state: z.literal("complete") }),
        z.object({
          state: z.literal("incomplete"),
          missing: z.array(
            z.object({ kind: z.enum(["model-key", "connection"]), id }),
          ),
        }),
      ]),
      /** The providers a model key can be from, in the host's words. */
      providers: z
        .array(
          z.object({
            id,
            label: z.string(),
            accountId: z.boolean(),
            baseUrl: z.boolean(),
          }),
        )
        .min(1),
      scopes: z.array(z.enum(["user", "team"])).min(1),
      modelKeys: z.array(
        z.object({
          keyId: id,
          provider: id,
          label: z.string(),
          scope: z.enum(["user", "team"]),
          createdAt: time,
          baseUrl: z.string().nullable(),
        }),
      ),
      credentials: z.array(
        z.object({
          connectionId: id,
          name: z.string(),
          label: z.string(),
          kind: z.enum(["secret", "mcp", "openapi"]),
          origin: z.string(),
          destinations: z.array(destination).nullable(),
          credential: z.enum(["value", "sign-in", "none"]),
          placement: z
            .union([
              z.enum(["bearer", "basic"]),
              z.object({ header: z.string() }),
              z.object({ query: z.string() }),
            ])
            .nullable(),
          state: z.enum(["pending", "active", "reconnect_required"]),
          version: z.number().int().positive(),
          subjects: z.array(subject),
        }),
      ),
      subjects: z.object({ agents: named, computers: named }),
      /** Whether images can be made here; absent where that needs no setup. */
      images: z.enum(["ready", "missing"]).optional(),
    }),
  ),
  /** Where one secret or credential was used. */
  usage: settingsRead(
    "vault.usage",
    z.strictObject({ connectionId: id }),
    z.object({ uses: z.array(use) }),
  ),
  /** Where one model key was used. */
  modelKeyUsage: settingsRead(
    "vault.model-key-usage",
    z.strictObject({ keyId: id }),
    z.object({ uses: z.array(use) }),
  ),
  /** The model each Agent runs on, for a host that keeps one per Agent. */
  agentModels: settingsRead(
    "vault.agent-models",
    noInput,
    z.object({
      /** Whether the host's own default model can reply. */
      models: z.enum(["ready", "missing", "unknown"]),
      /** What each provider offers, in USD per million tokens. */
      catalogs: z.record(
        z.string(),
        z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            input: z.number().nonnegative(),
            output: z.number().nonnegative(),
            /** Higher prompt-price tiers from this model's catalog. */
            tiers: z
              .array(
                z.object({
                  inputTokensAbove: z.number().int().nonnegative(),
                  input: z.number().nonnegative(),
                  output: z.number().nonnegative(),
                }),
              )
              .optional(),
            tools: z.boolean(),
          }),
        ),
      ),
      agents: z.array(
        z.object({
          agentId: id,
          name: z.string(),
          /** The host knows this Agent has no override; absent if it cannot say. */
          inheritsDefault: z.boolean().optional(),
          choice: z
            .object({
              keySource: z.enum([
                "workers-ai",
                "ai-gateway",
                "byok",
                "platform",
              ]),
              keyId: id.optional(),
              model: z.object({ providerId: z.string(), modelId: z.string() }),
              /** Set when the model chosen before is gone. */
              retirement: z
                .object({ reason: z.enum(["retired", "missing"]) })
                .optional(),
            })
            .nullable(),
        }),
      ),
    }),
  ),
  /** Change the model one Agent runs on. */
  chooseAgentModel: settingsChange(
    "vault.choose-agent-model",
    z.strictObject({ agentId: id, model: chosenModel }),
    done,
  ),
  /** Let one Agent or Computer use a secret, or stop it. */
  changeAccess: settingsChange(
    "vault.change-access",
    z.strictObject({
      connectionId: id,
      subject: z.strictObject({ kind: z.enum(["agent", "computer"]), id }),
      allowed: z.boolean(),
    }),
    done,
  ),
  /** Delete a secret, or a Connection's stored value. */
  revoke: settingsChange(
    "vault.revoke",
    z.strictObject({
      connectionId: id,
      expectedVersion: z.number().int().positive(),
    }),
    done,
  ),
  /** Delete a model key. */
  removeModelKey: settingsChange(
    "vault.remove-model-key",
    z.strictObject({ keyId: id }),
    done,
  ),
  /** What Agents run on when they don't pick a model; null when never set. */
  teamDefault: settingsRead(
    "vault.team-default",
    noInput,
    z.object({ current: defaultModel.nullable() }),
  ),
  /** Change what Agents run on when they don't pick a model. */
  chooseTeamDefault: settingsChange(
    "vault.choose-team-default",
    defaultModel,
    done,
  ),
  /** Store a model key. The host's window takes the key. */
  addModelKey: settingsQuestion("vault.add-model-key", noInput),
  /** Store a model key and run Agents on it from now on, in one window. */
  connectModel: settingsQuestion("vault.connect-model", noInput),
  /** Give a stored model key a new value. */
  replaceModelKey: settingsQuestion(
    "vault.replace-model-key",
    z.strictObject({ keyId: id }),
  ),
  /** Store a secret with the sites it may be sent to. */
  addSecret: settingsQuestion("vault.add-secret", noInput),
  /** Give a stored secret or credential a new value. */
  replaceCredential: settingsQuestion(
    "vault.replace-credential",
    z.strictObject({ connectionId: id }),
  ),
  /** Change the sites a secret may be sent to; the host's window asks. */
  changeSites: settingsQuestion(
    "vault.change-sites",
    z.strictObject({ connectionId: id }),
  ),
};
