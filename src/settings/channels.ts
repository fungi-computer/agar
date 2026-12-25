import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const lifecycle = z.enum(["active", "suspended"]);
const stored = {
  bindingId: id,
  agentId: id,
  lifecycle,
  authorityVersion: z.number().int().positive(),
};
const website = z.object({
  ...stored,
  selector: z.object({
    provider: z.literal("web"),
    siteKey: id,
    origins: z.array(z.string()).min(1).max(16),
    accent: z.string().optional(),
    turnstile: z.boolean().optional(),
  }),
  persona: z.string().max(4_000),
});
const discordBinding = z.object({
  ...stored,
  selector: z.object({
    provider: z.literal("discord"),
    guildId: z.string(),
    channelId: z.string(),
  }),
});
const otherBinding = z.object({
  ...stored,
  selector: z.object({ provider: z.enum(["event", "email", "game"]) }),
});
/** One saved channel. */
export const settingsChannelSchema = z.object({
  binding: z.union([website, discordBinding, otherBinding]),
  /** Set while the Agent does not yet serve the saved settings. */
  delivery: z.object({ state: z.enum(["pending", "failed"]) }).nullable(),
  /** The host's own page for this channel, when it has one. */
  pageUrl: z.url().optional(),
});
/** One saved channel as the Channels page shows it. */
export type SettingsChannel = z.output<typeof settingsChannelSchema>;
/** One saved Discord channel. */
export type SettingsDiscordChannel = SettingsChannel & {
  binding: z.output<typeof discordBinding>;
};

const agent = z.object({ agentId: id, name: z.string() });
const discordSetup = z.object({
  applicationId: z.string(),
  installations: z.array(
    z.object({
      applicationId: z.string(),
      guildId: z.string(),
      name: z.string(),
    }),
  ),
});
/** The Discord servers the Fungi bot, or the Team's own, is in. */
export type SettingsDiscordSetup = z.output<typeof discordSetup>;
const snowflake = z.string().regex(/^[0-9]{17,20}$/u);
const version = z.number().int().positive();

const conversation = z.object({
  sessionId: id,
  label: z.string(),
  lastEventAt: z.number().int().nonnegative(),
});
const transcript = z.object({
  sessionId: id,
  label: z.string(),
  lines: z.array(
    z.object({ role: z.enum(["visitor", "agent"]), text: z.string() }),
  ),
});
const oneBinding = z.strictObject({ bindingId: id });
const oneConversation = z.strictObject({ bindingId: id, sessionId: id });
/** An owner's own Discord application; its bot token never comes back. */
export const settingsDiscordApplicationSchema = z.object({
  ...stored,
  selector: z.object({
    provider: z.literal("discord"),
    applicationId: snowflake,
    publicKey: z.string(),
    guildIds: z.array(snowflake),
    channelIds: z.array(snowflake),
  }),
  persona: z.string(),
});

/** What the Channels page asks its host for. */
export const channelsActions = {
  list: settingsRead(
    "channels.list",
    noInput,
    z.object({
      embedOrigin: z.url(),
      /** Host settings an owner still has to add; a host with none omits this. */
      missing: z
        .object({
          host: z.enum(["trial", "cloudflare", "server"]),
          chat: z.array(z.string()),
          check: z.array(z.string()),
        })
        .optional(),
      channels: z.array(settingsChannelSchema),
      /** The host's page for adding incoming events. */
      addEventsUrl: z.url().optional(),
    }),
  ),
  agents: settingsRead(
    "channels.agents",
    noInput,
    z.object({ agents: z.array(agent) }),
  ),
  createAssistant: settingsChange(
    "channels.create-assistant",
    z.strictObject({ name: z.string().trim().min(1).max(256) }),
    z.object({ agent }),
  ),
  createWebsite: settingsChange(
    "channels.create-website",
    z.strictObject({
      agentId: id,
      origins: z.array(z.string().max(253)).min(1).max(16),
      persona: z.string().max(4_000),
    }),
    z.object({ binding: website }),
  ),
  updateWebsite: settingsChange(
    "channels.update-website",
    z.strictObject({
      bindingId: id,
      expectedVersion: version,
      lifecycle: lifecycle.optional(),
      turnstile: z.boolean().optional(),
      rotateSiteKey: z.literal(true).optional(),
    }),
    z.object({ binding: website }),
  ),
  retryDelivery: settingsChange(
    "channels.retry-delivery",
    z.strictObject({ agentId: id }),
    z.object({}),
  ),
  /** Null where the host has no Discord set up. */
  discordSetup: settingsRead(
    "channels.discord-setup",
    noInput,
    z.object({ setup: discordSetup.nullable() }),
  ),
  connectDiscordChannel: settingsChange(
    "channels.connect-discord-channel",
    z.strictObject({ agentId: id, guildId: snowflake, channelId: snowflake }),
    z.object({}),
  ),
  setDiscordLifecycle: settingsChange(
    "channels.set-discord-lifecycle",
    z.strictObject({ bindingId: id, expectedVersion: version, lifecycle }),
    z.object({}),
  ),
  /** Adding the bot leaves for Discord, so the host does it. */
  connectDiscord: settingsQuestion("channels.connect-discord", noInput),
  /** The bot's token is typed in the host's own window. */
  connectOwnBot: settingsQuestion("channels.connect-own-bot", noInput),
  /** A host that keeps website conversations in Settings answers these two. */
  conversations: settingsRead(
    "channels.conversations",
    oneBinding,
    z.object({ conversations: z.array(conversation) }),
  ),
  transcript: settingsRead("channels.transcript", oneConversation, transcript),
  /** The owner's own Discord applications, on a host that shares no bot. */
  discordApplications: settingsRead(
    "channels.discord-applications",
    noInput,
    z.object({
      /** Where Discord posts what members ask. */
      interactionsOrigin: z.url(),
      agents: z.array(agent),
      applications: z.array(settingsDiscordApplicationSchema),
    }),
  ),
  setDiscordApplicationLifecycle: settingsChange(
    "channels.set-discord-application-lifecycle",
    z.strictObject({ bindingId: id, expectedVersion: version, lifecycle }),
    z.object({ application: settingsDiscordApplicationSchema }),
  ),
  registerDiscordCommands: settingsChange(
    "channels.register-discord-commands",
    oneBinding,
    z.object({
      registered: z.array(snowflake),
      failed: z.array(snowflake),
    }),
  ),
  discordConversations: settingsRead(
    "channels.discord-conversations",
    oneBinding,
    z.object({ conversations: z.array(conversation) }),
  ),
  discordTranscript: settingsRead(
    "channels.discord-transcript",
    oneConversation,
    transcript,
  ),
  /** Replies that never reached Discord. */
  discordUndelivered: settingsRead(
    "channels.discord-undelivered",
    oneBinding,
    z.object({
      undelivered: z.array(
        z.object({
          interactionId: z.string(),
          label: z.string(),
          state: z.enum(["expired", "failed"]),
          closedAt: z.number(),
        }),
      ),
    }),
  ),
  /** The application's bot token is typed in the host's own window. */
  addDiscordApplication: settingsQuestion(
    "channels.add-discord-application",
    noInput,
    z.object({ bindingId: id }),
  ),
};
