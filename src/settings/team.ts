import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const cursor = z.string().min(1).max(1_024);
const pageInput = z.strictObject({ cursor: cursor.optional() });
const nextCursor = z.string().nullable();
const role = z.enum(["owner", "admin", "member"]);
const done = z.object({});

const delivery = z.object({
  /** Whether the email went out, and why not when it did not. */
  delivery: z.enum([
    "sent",
    "pending",
    "mail-paused",
    "mail-held",
    "mail-waiting",
    "mail-rejected",
    "mail-expired",
    "mail-unconfigured",
  ]),
  /** True when the sender has no invite left for somebody new to Fungi. */
  noInviteLeft: z.boolean(),
});

/** Who made a change, and when. */
const change = {
  id: z.string(),
  actorUserId: z.string(),
  actorRole: role,
  occurredAt: z.number(),
};
const history = <Entry extends z.ZodType>(entry: Entry) =>
  z.object({ entries: z.array(entry), nextCursor });

/** What a Team's own page reads and changes: its name, people and history. */
export const teamActions = {
  /** What the Team is called and its short address. */
  details: settingsRead(
    "team.details",
    noInput,
    z.object({ name: z.string(), handle: z.string() }),
  ),
  /** Give the Team another name. */
  rename: settingsChange(
    "team.rename",
    z.strictObject({ name: z.string().min(1).max(400) }),
    done,
  ),
  /** Whether an address is free, and one that is when it is not. */
  checkAddress: settingsRead(
    "team.check-address",
    z.strictObject({ handle: z.string().min(1).max(32) }),
    z.object({
      available: z.boolean(),
      /** What follows the address on the web, or null without one. */
      domain: z.string().nullable(),
      suggestion: z.string().nullable(),
    }),
  ),
  /** Move the Team to another address; the host takes the desktop along. */
  changeAddress: settingsQuestion(
    "team.change-address",
    z.strictObject({ handle: z.string().min(1).max(32) }),
  ),
  /** The people in the Team, a page at a time. */
  members: settingsRead(
    "team.members",
    pageInput,
    z.object({
      members: z.array(
        z.object({
          userId: z.string(),
          name: z.string().nullable(),
          email: z.string().nullable(),
          /** Null when the day was never recorded. */
          joinedAt: z.number().nullable(),
          role,
        }),
      ),
      nextCursor,
    }),
  ),
  /** Make a member an admin, or an admin a member. */
  setRole: settingsChange(
    "team.set-role",
    z.strictObject({ userId: id, role: z.enum(["admin", "member"]) }),
    done,
  ),
  /** Take somebody out of the Team. */
  removeMember: settingsChange(
    "team.remove-member",
    z.strictObject({ userId: id }),
    z.object({
      /** False while their open windows still have to close. */
      finished: z.boolean(),
    }),
  ),
  /** Hand the Team and its billing to another member. */
  transfer: settingsQuestion("team.transfer", z.strictObject({ userId: id })),
  /** Step out of the Team. */
  leave: settingsQuestion("team.leave", noInput),
  /** Whether the Team can be closed, and what stops it. */
  closing: settingsRead(
    "team.closing",
    noInput,
    z.object({
      obstacle: z
        .enum(["personal", "system", "open-invoice", "unavailable"])
        .nullable(),
    }),
  ),
  /** Agents whose maker left the Team. */
  agentsWithoutMaker: settingsRead(
    "team.agents-without-maker",
    noInput,
    z.object({ agents: z.array(z.object({ agentId: id, name: z.string() })) }),
  ),
  /** Have one of them act with this person's rights from now on. */
  takeOverAgent: settingsQuestion(
    "team.take-over-agent",
    z.strictObject({ agentId: id }),
  ),
  /** Open the page where the invoice that keeps the Team open is paid. */
  payInvoice: settingsQuestion("team.pay-invoice", noInput),
  /** Close the Team for good. */
  close: settingsQuestion("team.close", noInput),
  /** The invitations the Team sent, a page at a time. */
  invitations: settingsRead(
    "team.invitations",
    pageInput,
    z.object({
      invitations: z.array(
        z.object({
          invitationId: z.string(),
          email: z.string(),
          state: z.string(),
          expiresAt: z.number(),
          /** Why its email is not out, or null when nothing says so. */
          unsent: z
            .enum(["paused", "waiting", "rejected", "expired", "unconfigured"])
            .nullable(),
        }),
      ),
      nextCursor,
    }),
  ),
  /** Invite one person by email. */
  invite: settingsChange(
    "team.invite",
    z.strictObject({ email: z.string().min(1).max(320) }),
    delivery,
  ),
  /** Send an invitation's email again. */
  resendInvitation: settingsChange(
    "team.resend-invitation",
    z.strictObject({ invitationId: id }),
    delivery,
  ),
  /** Make an invitation's link stop working. */
  revokeInvitation: settingsChange(
    "team.revoke-invitation",
    z.strictObject({ invitationId: id }),
    delivery,
  ),
  /** Who changed roles, invitations and membership. */
  teamHistory: settingsRead(
    "team.history",
    pageInput,
    history(
      z.object({
        ...change,
        subjectUserId: z.string(),
        kind: z.string(),
        oldHandle: z.string().nullable(),
        newHandle: z.string().nullable(),
        fromRole: role.nullable(),
        toRole: role.nullable(),
      }),
    ),
  ),
  /** Who added or changed a channel. */
  channelHistory: settingsRead(
    "team.channel-history",
    pageInput,
    history(
      z.object({
        ...change,
        kind: z.enum(["created", "updated", "secret-replaced"]),
        provider: z.enum(["web", "event", "discord"]),
        agentId: z.string(),
        agentName: z.string().nullable(),
      }),
    ),
  ),
  /** Who changed App permissions, model keys and Team keys. */
  adminHistory: settingsRead(
    "team.admin-history",
    pageInput,
    history(
      z.object({
        ...change,
        /** The Team key that made the change, by the name it had then. */
        viaKey: z.string().nullable(),
        subject: z.string(),
        what: z.discriminatedUnion("kind", [
          z.object({
            kind: z.literal("app-permissions"),
            appId: z.string(),
            appName: z.string().nullable(),
            /**
             * Set when what changed is which code runs, or which App does a
             * job, and not the permissions. A shell that predates this shows
             * the row as a permission change.
             */
            change: z.enum(["version", "role"]).optional(),
          }),
          z.object({
            kind: z.enum([
              "model-key-added",
              "model-key-replaced",
              "model-key-removed",
            ]),
            provider: z.string(),
            label: z.string(),
          }),
          z.object({
            kind: z.literal("model-default"),
            source: z.enum(["platform", "byok"]).nullable(),
            model: z.string().nullable(),
          }),
          z.object({
            kind: z.enum(["key-issued", "key-changed", "key-revoked"]),
            name: z.string().nullable(),
          }),
        ]),
      }),
    ),
  ),
  /** Agents that were put away, and can come back. */
  archivedAgents: settingsRead(
    "team.archived-agents",
    noInput,
    z.object({
      agents: z.array(
        z.object({
          agentId: z.string(),
          name: z.string(),
          /** The Hub lets this person bring it back. */
          mayRestore: z.boolean(),
        }),
      ),
    }),
  ),
  /** Bring an archived Agent back. */
  restoreAgent: settingsChange(
    "team.restore-agent",
    z.strictObject({ agentId: id }),
    done,
  ),
};
