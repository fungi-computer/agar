import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const snowflake = z.string().regex(/^[0-9]{17,20}$/u);
/** Discord parents supported for ordinary messages and posts. */
export const discordChannelTypeSchema = z.union([
  z.literal(0),
  z.literal(5),
  z.literal(15),
  z.literal(16),
]);
const lifecycle = z.enum(["active", "suspended"]);
/** The owner's channel choice; guest-room is never Everything plus a flag. */
export const channelOutsideAccessSchema = z.enum([
  "chat",
  "read-notes",
  "write-notes",
  "guest-room",
  "everything",
]);
/** Measured-token and concurrency limits, not an all-cost or dollar cap. */
export const channelSpendSchema = z.strictObject({
  seats: z.number().int().min(1).max(25),
  tokensPerDay: z.number().int().positive().max(20_000_000),
});
/** The server stores this whenever a guest-room binding has no chosen limit. */
export const guestRoomDefaultSpend = Object.freeze({
  seats: 4,
  tokensPerDay: 100_000,
});
/** Host-reported facts only: a Computer's existence is not readiness. */
export const guestRoomViewSchema = z.strictObject({
  state: z.enum(["preparing", "ready", "needs_update", "none"]).optional(),
  tokensToday: z.number().int().nonnegative().optional(),
});
/** What Settings may say about a guest room from actual runtime and meter facts. */
export type GuestRoomView = z.output<typeof guestRoomViewSchema>;
/** Owner-direct input only: never sent over an App rail or returned. */
export const discordBotLookupSchema = z.strictObject({
  botToken: z.string().trim().min(1).max(256),
  guildId: snowflake.optional(),
});
/** Public Discord facts; a lookup keeps no credential or reusable attestation. */
export const discordBotDiscoverySchema = z.object({
  applicationId: snowflake,
  botUserId: snowflake,
  publicKey: z.string().regex(/^[a-f0-9]{64}$/iu),
  name: z.string(),
  messageContent: z.boolean(),
  invitationUrl: z.url({ protocol: /^https$/u, hostname: /^discord\.com$/u }),
  guilds: z.array(z.object({ id: snowflake, name: z.string() })).max(2_000),
  guildId: snowflake.nullable(),
  channels: z
    .array(
      z.object({
        id: snowflake,
        name: z.string(),
        type: discordChannelTypeSchema.optional(),
        problem: z
          .enum([
            "view_channel",
            "send_messages",
            "read_message_history",
            "send_messages_in_threads",
          ])
          .optional(),
      }),
    )
    .max(500),
});
export type DiscordBotDiscovery = z.output<typeof discordBotDiscoverySchema>;
/** Reading permission admits a connection; missing send permissions stay visible warnings. */
export function discordBotChannelReadable(
  channel: DiscordBotDiscovery["channels"][number],
): boolean {
  return (
    channel.problem !== "view_channel" &&
    channel.problem !== "read_message_history"
  );
}
/** Facts are re-read from Discord on save, never trusted from a lookup response. */
export const connectDiscordBotSchema = discordBotLookupSchema.extend({
  agentId: id,
  guildId: snowflake,
  channelId: snowflake,
  approval: z.enum(["required", "automatic"]),
  outsideAccess: channelOutsideAccessSchema.optional(),
  spend: channelSpendSchema.optional(),
});
export type ConnectDiscordBot = z.output<typeof connectDiscordBotSchema>;
/** One channel line of a single Connect; a window may send many at once. */
export const discordChannelLineSchema = z.object({
  /** The window's own name for this line, so each result finds its row. */
  lineId: z.string().min(1).max(64),
  channelId: snowflake,
  agentId: id,
  approval: z.enum(["required", "automatic"]),
  outsideAccess: channelOutsideAccessSchema.optional(),
  spend: channelSpendSchema.optional(),
});
export type DiscordChannelLine = z.output<typeof discordChannelLineSchema>;
/**
 * Connect channels of one bot in a single pass. The token is given only while
 * Fungi does not hold one yet; afterwards the sealed one is used.
 */
export const connectDiscordChannelsSchema = z.object({
  botToken: connectDiscordBotSchema.shape.botToken.optional(),
  /** Which of this Team's own bots is meant; never guessed on the server. */
  applicationId: snowflake.optional(),
  guildId: snowflake,
  lines: z.array(discordChannelLineSchema).min(1).max(25),
});
export type ConnectDiscordChannels = z.output<
  typeof connectDiscordChannelsSchema
>;
/** Ask again which channels this bot has; the sealed token is used if none is given. */
export const discordBotChannelsSchema = z.object({
  botToken: connectDiscordBotSchema.shape.botToken.optional(),
  applicationId: snowflake.optional(),
  guildId: snowflake.optional(),
});
/** Give the same bot a new token; another bot's token is refused. */
export const replaceDiscordTokenSchema = z.object({
  botToken: connectDiscordBotSchema.shape.botToken,
  applicationId: snowflake.optional(),
});
/** Shared host-window words; provider failures never contribute their own text. */
export const discordBotProblems = {
  invalid_token:
    "Discord did not accept that bot token. Copy it again from Developer Portal → Bot.",
  provider_unavailable:
    "Discord is unavailable right now. Try again in a minute.",
  invalid_response:
    "Discord returned unreadable bot details. Try again in a minute.",
  bot_not_installed:
    "Add this bot to the selected server, then choose Check again.",
  wrong_channel:
    "That channel is not available in the selected server. Check again.",
  message_content_disabled:
    "In Discord Developer Portal → your application → Bot → Privileged Gateway Intents, switch on Message Content Intent, then choose Check again.",
  view_channel: "The bot needs View Channel permission in this channel.",
  send_messages: "The bot needs Send Messages permission in this channel.",
  read_message_history:
    "The bot needs Read Message History permission in this channel.",
  send_messages_in_threads:
    "The bot needs Send Messages in Threads permission in this channel.",
  lookup_limited: "Too many bot lookups. Wait a minute before checking again.",
  application_taken:
    "This bot is already connected elsewhere. Remove that connection before using it here.",
  place_taken:
    "This channel is already connected to an Agent. Remove that connection before choosing another.",
  following_unavailable:
    "This host has not enabled ordinary Discord messages yet.",
  invalid_input: "Check the bot token and your choices, then try again.",
  different_bot:
    "That token belongs to another bot. Paste a token of this same bot, or remove its channels first.",
  many_bots:
    "This Team has more than one Discord bot. Choose which bot you mean.",
  unknown_bot:
    "Fungi holds no token for that bot. Paste its token once, then add channels.",
  token_needed:
    "Fungi holds no token for this bot yet. Paste the bot token once, then add channels.",
  denied: "Only the current Team owner can connect or change a Discord bot.",
};
/** Fixed owner-window copy: admission is determined by channel kind, not approval. */
export function discordCallingDescription(
  channelType: z.output<typeof discordChannelTypeSchema> | undefined,
): string {
  return channelType === 15 || channelType === 16
    ? "Each forum post is one conversation. New posts and later messages are answered inside that post without a mention."
    : "This channel shares one ongoing conversation. Mention the bot or reply to its message to call it; replies stay here. Text threads join on a mention with their own conversation. Other chat starts no model work. Only when called, it reads recent messages with their authors, up to 100 messages and 16,000 characters including your call. There is no background chat log; context read at a call is kept with the conversation.";
}

/** Following is an explicit choice on one named Discord parent, never a server wildcard. */
export const discordFollowSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  /** "required": the owner approves each answer. "automatic": it posts. */
  approval: z.enum(["required", "automatic"]),
});
/** The owner's stored ordinary-message policy; absence means off. */
export type DiscordFollowSettings = z.output<
  typeof discordFollowSettingsSchema
>;
/** Host-reported health, separate from the owner's permission to read. */
export const discordFollowStatusSchema = z.enum([
  "off",
  "connecting",
  "connected",
  "disconnected",
  "content-denied",
  "history-gap",
  "paused",
]);
const stored = {
  bindingId: id,
  agentId: id,
  lifecycle,
  authorityVersion: z.number().int().positive(),
  /** Read-only host refusal; saved choices remain unchanged. */
  unavailableReason: z.literal("hosted_agent_required").optional(),
  /** Absent on channels connected before the owner had this choice. */
  outsideAccess: channelOutsideAccessSchema.optional(),
  spend: channelSpendSchema.optional(),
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
/** One saved named Discord channel, without custody credentials. */
export const settingsDiscordBindingSchema = z.object({
  ...stored,
  follow: discordFollowSettingsSchema.optional(),
  followStatus: discordFollowStatusSchema.optional(),
  /** Messages held because the channel's approval cards are all unanswered. */
  followWaiting: z.number().int().positive().optional(),
  /** Why the bot answers nothing now, whatever its settings. */
  followHalted: z.enum(["team_suspended", "no_credit"]).optional(),
  retentionDays: z.number().int().positive().optional(),
  selector: z.object({
    provider: z.literal("discord"),
    guildId: z.string(),
    channelId: z.string(),
    threadId: z.string().nullable().optional(),
    applicationId: z.string().optional(),
    gatewayOnly: z.literal(true).optional(),
    botUserId: snowflake.optional(),
    botName: z.string().optional(),
    guildName: z.string().optional(),
    channelName: z.string().optional(),
    channelType: discordChannelTypeSchema.optional(),
  }),
});
const otherBinding = z.object({
  ...stored,
  selector: z.object({ provider: z.enum(["event", "email", "game"]) }),
});
/** One saved channel. */
export const settingsChannelSchema = z.object({
  binding: z.union([website, settingsDiscordBindingSchema, otherBinding]),
  /** Set while the Agent does not yet serve the saved settings. */
  delivery: z.object({ state: z.enum(["pending", "failed"]) }).nullable(),
  /** The host's own page for this channel, when it has one. */
  pageUrl: z.url().optional(),
  /** Omitted when this host has no measured facts; absence never means ready. */
  guestRoom: guestRoomViewSchema.optional(),
});
/** One saved channel as the Channels page shows it. */
export type SettingsChannel = z.output<typeof settingsChannelSchema>;
/** One saved Discord channel. */
export type SettingsDiscordChannel = SettingsChannel & {
  binding: z.output<typeof settingsDiscordBindingSchema>;
};

const agent = z.object({ agentId: id, name: z.string() });
const discordSetup = z.object({
  applicationId: z.string().optional(),
  /** Whether the host lets an owner turn following on. */
  following: z.boolean(),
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

/** One followed message's case, for the Team owner while the channel keeps it. */
export const discordFollowCaseSchema = z.strictObject({
  at: z.number().int().nonnegative(),
  /** The admitted question, not an Agent-authored case summary. */
  question: z.string().optional(),
  reply: z.string().optional(),
  attempt: z.number().int().positive(),
  state: z.enum([
    "no_draft",
    "waiting",
    "sending",
    "posted",
    "denied",
    "not_posted",
    "unconfirmed",
    "expired",
  ]),
  /** Why it is not in Discord, in plain words. */
  problem: z.string().optional(),
});
export const discordFollowCasesSchema = z.strictObject({
  cases: z.array(discordFollowCaseSchema),
});
/** One case as the channel's settings window lists it. */
export type DiscordFollowCase = z.output<typeof discordFollowCaseSchema>;

/** What the Channels page asks its host for. */
export const channelsActions = {
  /** Only the host's owner window supplies the policy; the App supplies an id. */
  discordFollow: settingsQuestion(
    "channels.discord-follow",
    z.strictObject({ bindingId: id }),
  ),
  /** A human manages person policy in the host window; the App supplies only a binding. */
  discordPeople: settingsQuestion(
    "channels.discord-people",
    z.strictObject({ bindingId: id }),
  ),
  /** The host reads the channel and draws the choice; an App supplies no choice. */
  outsideAccess: settingsQuestion(
    "channels.outside-access",
    z.strictObject({
      bindingId: id,
      provider: z.enum(["web", "discord", "event"]),
    }),
  ),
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
    z.strictObject({ hosted: z.boolean().optional() }),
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
  /** One click: who approves, and which messages are answered. */
  setDiscordFollow: settingsChange(
    "channels.set-discord-follow",
    z.strictObject({
      bindingId: id,
      expectedVersion: version,
      follow: discordFollowSettingsSchema,
    }),
    z.object({}),
  ),
  /** Adding the bot leaves for Discord, so the host does it. */
  connectDiscord: settingsQuestion("channels.connect-discord", noInput),
  /** The bot's token is typed in the host's own window. */
  connectOwnBot: settingsQuestion("channels.connect-own-bot", noInput),
  /** Removal is confirmed in the trusted host window, not in an App. */
  disconnectDiscordBot: settingsQuestion(
    "channels.disconnect-discord-bot",
    oneBinding,
  ),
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
