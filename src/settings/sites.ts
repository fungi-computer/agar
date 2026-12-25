import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const siteId = z.string().min(1).max(256);
const visibility = z.enum(["private", "unlisted", "public"]);
/** Every address is the host's own; a page never builds one. */
const address = z.url({ protocol: /^https?$/u });
const named = { siteId, name: z.string(), url: address };
const site = z.discriminatedUnion("visibility", [
  z.object({ ...named, visibility: z.literal("private") }),
  // Only the member who asked for it; chosen in the Pages App.
  z.object({ ...named, visibility: z.literal("member") }),
  z.object({ ...named, visibility: z.literal("public") }),
  z.object({
    ...named,
    visibility: z.literal("unlisted"),
    shareUrl: address,
  }),
]);

/** One published Site as the Sites page shows it. */
export type SettingsSite = z.output<typeof site>;

/** What the Sites page reads. */
export const settingsSitesSchema = z.object({
  sites: z.array(site),
  /** Every Site of the Team that isn't deleted. */
  used: z.number().int().nonnegative(),
  /** What the plan allows. Null when the host couldn't say. */
  allowance: z
    .object({
      limit: z.number().int().positive().nullable(),
      /** The host's whole sentence for a full Team, with the way out. */
      refusal: z.string(),
      /** Whether Pro would raise the number. */
      proGivesMore: z.boolean(),
    })
    .nullable(),
  /**
   * Sites that stopped answering, and the host's whole sentence why with the
   * way out. Absent or null also when the host couldn't say.
   */
  stopped: z
    .object({ siteIds: z.array(siteId), reason: z.string() })
    .nullable()
    .optional(),
});

const claimId = z.string().min(1).max(64);
const siteDomain = z.object({
  claimId,
  siteId,
  hostname: z.string(),
  /** `example.com` itself, which many DNS providers can't point here. */
  bare: z.boolean(),
  /** The one thing that is happening, or that is still missing. */
  status: z.enum([
    "waiting_for_dns",
    "making_certificate",
    "live",
    "unpaid",
    "removing",
  ]),
  /** The host's whole sentence about what is wrong. */
  problem: z.string().nullable(),
  /**
   * Another member keeps its Site to themselves, so this person's list of Sites
   * lacks it. False while the domain is being removed.
   */
  keptByAnother: z.boolean(),
  /** When it is let go unless something changes. */
  endsAt: z.number().nullable(),
  /** What its DNS needs; everything here is public there. */
  records: z.array(
    z.object({
      type: z.enum(["TXT", "CNAME"]),
      name: z.string(),
      value: z.string(),
    }),
  ),
  monthlyCents: z.number(),
});
/** A Site's own domain, such as `www.example.com`. */
export type SettingsSiteDomain = z.output<typeof siteDomain>;

/** The own domains of all Sites. */
export const settingsSiteDomainsSchema = z.object({
  /** What a new one costs a month; null while none can be added. */
  monthlyCents: z.number().nullable(),
  domains: z.array(siteDomain),
});
/** The own domains of all Sites. */
export type SettingsSiteDomains = z.output<typeof settingsSiteDomainsSchema>;

/** What the Sites page asks its host for. */
export const sitesActions = {
  list: settingsRead("sites.list", noInput, settingsSitesSchema),
  setVisibility: settingsChange(
    "sites.set-visibility",
    z.strictObject({
      siteId,
      /** What the person saw when they chose; a stale one is refused. */
      from: z.enum([...visibility.options, "member"]),
      visibility,
    }),
    z.object({}),
  ),
  rotateLink: settingsChange(
    "sites.rotate-link",
    z.strictObject({ siteId }),
    z.object({}),
  ),
  delete: settingsChange(
    "sites.delete",
    z.strictObject({ siteId }),
    z.object({}),
  ),
  domains: settingsRead("sites.domains", noInput, settingsSiteDomainsSchema),
  /** Looks at the domain's DNS now, instead of in a while. */
  checkDomain: settingsChange(
    "sites.check-domain",
    z.strictObject({ claimId }),
    settingsSiteDomainsSchema,
  ),
  removeDomain: settingsChange(
    "sites.remove-domain",
    z.strictObject({ claimId }),
    settingsSiteDomainsSchema,
  ),
  /** Asks which spelling to use and whether the monthly price is fine. */
  addDomain: settingsQuestion(
    "sites.add-domain",
    z.strictObject({ siteId, hostname: z.string().min(1).max(300) }),
  ),
  /** Asks to pay for a domain again that stopped. */
  renewDomain: settingsQuestion(
    "sites.renew-domain",
    z.strictObject({ claimId }),
  ),
};
