import * as Schema from "effect/Schema";
import * as z from "zod";
import {
  WhistleAgentAuthority,
  type WhistleContribution,
} from "@fungi.computer/whistle";
import { parseJsonObject } from "@fungi.computer/whistle/wire";
import {
  appOpenCommand,
  appOpenFileCommand,
  appOpenTargetSchema,
  type AppOpenRouting,
  type AppOpenPresentation,
} from "./apps.js";
import {
  filesLocation,
  filesNavigateIntent,
  filesRole,
} from "./roles/files.js";

/**
 * Present Apps through an already admitted host-only routing port. These commands only
 * open an empty App or a files-role location; they accept no arbitrary intent,
 * command, URL, purchase or permission decision from an Agent.
 */
export function appOpenCommands(host: AppOpenRouting): WhistleContribution {
  return {
    // This native source owns navigation only; guest declarations cannot opt in.
    agentAuthority: new WhistleAgentAuthority("automatic"),
    sourceId: appOpenCommand.namespace,
    namespace: appOpenCommand.namespace,
    commands: [
      {
        id: appOpenCommand.id,
        title: "Open App",
        category: "Apps",
        projections: { agent: {} },
        action: {
          inputSchema: parseJsonObject(
            Schema.toJsonSchemaDocument(appOpenTargetSchema, {
              onExcessProperty: "error",
            }).schema,
          ),
        },
        handler: async ({ arguments: input, origin, signal }) => {
          signal?.throwIfAborted();
          const target = Schema.decodeUnknownSync(appOpenTargetSchema, {
            onExcessProperty: "error",
          })(input);
          const request: AppOpenPresentation = {
            ...target,
            intent: { kind: "navigate", params: [] },
          };
          if (origin === "agent") Object.assign(request, { origin });
          await host.open(request);
          return { opened: true };
        },
      },
      {
        id: appOpenFileCommand.id,
        title: "Open file",
        category: "Apps",
        description:
          "Present a repository file or a path on the files App's host-selected Computer; never edit or submit it",
        projections: { agent: {} },
        action: { inputSchema: parseJsonObject(z.toJSONSchema(filesLocation)) },
        handler: async ({ arguments: input, origin, signal }) => {
          signal?.throwIfAborted();
          const request: AppOpenPresentation = {
            role: filesRole,
            intent: filesNavigateIntent(filesLocation.parse(input)),
          };
          if (origin === "agent") Object.assign(request, { origin });
          await host.open(request);
          return { opened: true };
        },
      },
    ],
  };
}
