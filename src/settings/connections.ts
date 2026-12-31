import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const version = z.number().int().positive();
const done = z.object({});

/** All of a service, only its reads, or the tools named here. */
const access = z.union([
  z.enum(["all", "read"]),
  z.array(z.string().min(1).max(256)).max(256),
]);
const agents = z.array(z.object({ agentId: id, name: z.string() }));

const toolReviewSchema = z.object({
  name: z.string().min(1),
  /** The service's own word for it. */
  suggested: z.enum(["read", "write"]),
  confirmed: z.boolean(),
});

/** One remote service, and which Agents may use it. */
export const connectionSchema = z.object({
  connectionId: id,
  name: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(["mcp", "openapi"]),
  url: z.string().min(1),
  auth: z.enum(["none", "token", "oauth"]),
  state: z.enum(["connected", "pending", "reconnect_required"]),
  grants: z.array(
    z.object({
      agentId: id,
      access,
      /** The admin who allowed it stopped being one, so the Agent can't use it. */
      ended: z.boolean().optional(),
    }),
  ),
});

const method = z.enum([
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);
const operation = z.strictObject({ method, path: z.string().min(1).max(2048) });
/** One operation of an API that Agents can be given. */
export const apiOperationSchema = z.object({
  status: z.literal("supported"),
  name: z.string(),
  method,
  path: z.string(),
  effect: z.enum(["read", "write"]),
  description: z.string(),
  tags: z.array(z.string()),
});

/** What a spec offers, read by the host. */
export const apiPreviewSchema = z.object({
  title: z.string(),
  version: z.string(),
  servers: z.array(z.string()),
  authHints: z.array(
    z.object({
      kind: z.enum([
        "api_key_header",
        "api_key_query",
        "bearer",
        "oauth",
        "unsupported",
      ]),
      /** The header or parameter a key goes in. */
      name: z.string().optional(),
    }),
  ),
  operations: z.array(
    z.discriminatedUnion("status", [
      apiOperationSchema,
      z.object({
        status: z.literal("unsupported"),
        name: z.string(),
        method: z.string(),
        path: z.string(),
        reason: z.string(),
      }),
    ]),
  ),
});

/** An API to add, without how it signs in. */
export const apiSchema = z.strictObject({
  /** Repeating an add under the same id repeats its answer. */
  requestId: id,
  label: z.string().trim().min(1).max(80),
  bindingName: z
    .string()
    .min(1)
    .max(75)
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/u),
  baseUrl: z.string().min(1).max(2048),
  source: z.string().max(2 * 1024 * 1024),
  selected: z.array(operation).min(1).max(64),
});
/** How an API signs in, never the secret itself. */
export const apiSignInSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("bearer") }),
  z.strictObject({
    kind: z.enum(["api_key_header", "api_key_query"]),
    param: z.string().min(1).max(128),
  }),
  z.strictObject({ kind: z.literal("oauth"), provider: id }),
]);

const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("app"), installationId: id }),
  z.strictObject({ kind: z.literal("openapi"), connectorId: id }),
]);
const level = z.enum(["read", "write"]);
/** An App or API that Agents can be connected to, or the Team's own Git. */
export const connectorSchema = z.object({
  id,
  kind: z.enum(["git", "app", "openapi"]),
  name: z.string(),
  description: z.string(),
  status: z.enum(["available", "unavailable"]),
  levels: z.array(level),
  access: z.array(
    z.object({
      subject: z.object({ kind: z.enum(["agent", "computer"]), id }),
      level: z.enum(["read", "write", "custom"]),
    }),
  ),
  installationId: id.nullable(),
  requiresComputer: z.boolean(),
  computerPolicyConfigured: z.boolean(),
  allowedComputerIds: z.array(id).nullable(),
  relationships: z.array(
    z.object({ agentId: id, attachmentId: id, version, attached: z.boolean() }),
  ),
});

/** A GitHub repository, as `owner/name`. */
export const repositorySchema = z.strictObject({
  owner: z.string().min(1).max(256),
  name: z.string().min(1).max(256),
});
const gitOperation = z.enum([
  "git.team.list",
  "git.team.read",
  "git.team.write",
  "git.team.apps",
]);
const gitGrant = {
  /** Fresh owner consent for direct changes to this exact selected scope. */
  canonicalWrite: z.boolean().optional(),
  operations: z.array(gitOperation).max(4),
  repositories: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("all-team-repositories") }),
    z.strictObject({
      kind: z.literal("selected-repositories"),
      names: z.array(z.string().max(128)).max(256),
    }),
  ]),
};
const tracker = z.object({
  grant: z
    .object({
      repository: z.string().min(1),
      branch: z.string(),
      /** Goes up with every change, so a late answer never wins. */
      revision: version,
      state: z.enum(["authorizing", "active", "revoking", "revoked"]),
    })
    .nullable(),
});

/** What Agents may do with a connection; absent on a host that sets no limit. */
const agentUse = z.enum(["off", "read-only"]).optional();

/** What the Connections page asks its host for. No secret ever comes back. */
export const connectionsActions = {
  /** Every remote service, and which Agents may use it. */
  list: settingsRead(
    "connections.list",
    noInput,
    z.object({
      callbackUrl: z.string().min(1).nullable(),
      agentUse,
      agents,
      connections: z.array(connectionSchema),
    }),
  ),
  /** The tools one service offers. */
  tools: settingsRead(
    "connections.tools",
    z.strictObject({ connectionId: id }),
    z.object({ tools: z.array(z.string().min(1)) }),
  ),
  /** Each tool, what the service says of it, and whether it counts as reading. */
  reads: settingsRead(
    "connections.reads",
    z.strictObject({ connectionId: id }),
    z.object({ tools: z.array(toolReviewSchema) }),
  ),
  /** The tools that count as reading, replacing what was confirmed before. */
  confirmReads: settingsChange(
    "connections.confirm-reads",
    z.strictObject({
      connectionId: id,
      names: z.array(z.string().min(1)).max(1_024),
    }),
    done,
  ),
  /** What one Agent may do with a service; null takes it away. */
  changeAccess: settingsChange(
    "connections.change-access",
    z.strictObject({
      connectionId: id,
      agentId: id,
      access: access.nullable(),
    }),
    done,
  ),
  /** Remove a service and its stored token. */
  remove: settingsChange(
    "connections.remove",
    z.strictObject({ connectionId: id }),
    done,
  ),
  /** Connect a remote service. The host's window takes its address and token. */
  addService: settingsQuestion("connections.add-service", noInput),

  /** The Apps, APIs and Team Git that Agents can be connected to. */
  connectors: settingsRead(
    "connections.connectors",
    noInput,
    z.object({
      agentUse,
      connectors: z.array(connectorSchema),
      agents,
      computers: z.array(z.object({ computerId: id, name: z.string() })),
      /** The Team's Apps behind them, for their icon and permissions. */
      apps: z.array(
        z.object({
          installationId: id,
          appKey: id,
          icon: z.string().nullable(),
        }),
      ),
    }),
  ),
  /** The Apps one Agent can be connected to, and what it has. */
  agentConnectors: settingsRead(
    "connections.agent-connectors",
    z.strictObject({ agentId: id }),
    z.object({
      connectors: z.array(
        z.object({
          target,
          attachment: z
            .object({
              attachmentId: id,
              level,
              computerId: id.nullable(),
              version,
            })
            .nullable(),
        }),
      ),
    }),
  ),
  /** The Computers one Agent can use now. */
  agentComputers: settingsRead(
    "connections.agent-computers",
    z.strictObject({ agentId: id }),
    z.object({ computerIds: z.array(id) }),
  ),
  /** Connect an Agent to an App or API, or change how much it may do. */
  attach: settingsChange(
    "connections.attach",
    z.strictObject({
      requestId: id,
      agentId: id,
      attachmentId: id,
      target,
      level,
      computerId: id.nullable(),
      /** The version the person was looking at; 0 for a first one. */
      expectedVersion: z.number().int().nonnegative(),
    }),
    done,
  ),
  /** Take an App or API away from an Agent. */
  detach: settingsChange(
    "connections.detach",
    z.strictObject({ requestId: id, agentId: id, attachmentId: id }),
    done,
  ),

  /** The providers an API can sign in with here. */
  providers: settingsRead(
    "connections.providers",
    noInput,
    z.object({ providers: z.array(id) }),
  ),
  /** Read a spec from its address or its text. */
  previewApi: settingsRead(
    "connections.preview-api",
    z.discriminatedUnion("from", [
      z.strictObject({ from: z.literal("url"), url: z.string().max(2048) }),
      z.strictObject({
        from: z.literal("text"),
        source: apiSchema.shape.source,
      }),
    ]),
    z.object({ source: z.string(), preview: apiPreviewSchema }),
  ),
  /** Add an API that needs no sign-in. */
  addApi: settingsChange(
    "connections.add-api",
    apiSchema,
    z.object({ connectorId: id }),
  ),
  /**
   * Add an API with a key, a token or a sign-in, which the host's window takes.
   * The result is the new connector's id.
   */
  addSignedInApi: settingsQuestion(
    "connections.add-signed-in-api",
    apiSchema.extend({ auth: apiSignInSchema }),
    z.object({ connectorId: id }),
  ),
  /** The operations a saved API has. */
  api: settingsRead(
    "connections.api",
    z.strictObject({ connectorId: id }),
    z.object({ version, operations: z.array(apiOperationSchema) }),
  ),
  /** Call one operation of a saved API with its stored sign-in. */
  testApi: settingsChange(
    "connections.test-api",
    z.strictObject({
      connectorId: id,
      expectedVersion: version,
      operation,
      input: z.json(),
    }),
    z.object({
      /** What the API answered, as text to read. */
      result: z.string(),
    }),
  ),

  /** The GitHub repositories the Team's Computers can use. */
  repositories: settingsRead(
    "connections.repositories",
    noInput,
    z.object({
      computers: z.array(z.object({ computerId: id, name: z.string() })),
      connections: z.array(
        z.object({
          connectionId: id,
          computerId: id,
          repository: repositorySchema,
          /** Whether the person looking connected it. */
          yours: z.boolean(),
          /** What that person may do at GitHub; null once nothing proves it. */
          access: z.enum(["read", "push"]).nullable(),
          /** `reconnect_required`: that access ended; connect it again. */
          state: z.enum(["active", "reconnect_required"]),
        }),
      ),
      pending: z.array(
        z.object({
          requestId: id,
          computerId: id,
          repository: repositorySchema,
        }),
      ),
    }),
  ),
  /**
   * Connect a repository to a Computer. The host opens GitHub when it has to;
   * `check-repository` says when GitHub has confirmed.
   */
  connectRepository: settingsQuestion(
    "connections.connect-repository",
    z.strictObject({
      requestId: id,
      computerId: id,
      repository: repositorySchema,
    }),
    // "pending" while the person still has to finish at GitHub.
    z.object({ status: z.enum(["pending", "completed"]) }),
  ),
  /** Ask GitHub whether a repository is connected by now. */
  checkRepository: settingsChange(
    "connections.check-repository",
    z.strictObject({
      requestId: id,
      computerId: id,
      repository: repositorySchema,
    }),
    z.object({ status: z.enum(["pending", "completed"]) }),
  ),
  /** Take a repository away from a Computer. */
  disconnectRepository: settingsChange(
    "connections.disconnect-repository",
    z.strictObject({ requestId: id, computerId: id, connectionId: id }),
    done,
  ),

  /** What each Agent may do in the Team's own repositories. */
  gitAccess: settingsRead(
    "connections.git-access",
    noInput,
    z.object({
      grants: z.array(z.object({ agentId: id, version, ...gitGrant })),
      repositories: z.array(
        z.object({
          name: z.string().min(1),
          label: z.string().min(1),
        }),
      ),
    }),
  ),
  /** Change what one Agent may do in the Team's own repositories. */
  changeGitAccess: settingsChange(
    "connections.change-git-access",
    z.strictObject({
      agentId: id,
      /** The version the person was looking at; null for a first one. */
      expectedVersion: version.nullable(),
      ...gitGrant,
    }),
    done,
  ),
  /** Whether the issue tracker has a repository of its own. */
  tracker: settingsRead("connections.tracker", noInput, tracker),
  /** Let the issue tracker keep a repository, or stop it. */
  changeTracker: settingsChange(
    "connections.change-tracker",
    z.strictObject({ enabled: z.boolean() }),
    tracker,
  ),
};
