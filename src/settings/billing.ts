import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

/** US dollars as a plain decimal such as `"12.70"`, exact to the fifth place. */
const usd = z
  .string()
  .max(20)
  .regex(/^(?:0|[1-9]\d*)(?:\.\d{1,5})?$/u);
const instant = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const charges = z.object({ calls: count, usd });

/** The Team's credit: what it can spend, what is on hold and what it owes. */
const credit = z.object({
  availableUsd: usd,
  purchasedUsd: usd,
  onHoldUsd: usd,
  /** Pro's monthly credit; null without it. */
  included: z
    .object({
      grantedUsd: usd,
      remainingUsd: usd,
      expiresAt: instant,
      /** How much of what remains ends then; the rest lasts longer. */
      expiringUsd: usd,
      /** When the last of what remains ends. */
      lastExpiresAt: instant,
    })
    .nullable(),
  /** A payment that was taken back or is being disputed. */
  reversal: z
    .object({ heldUsd: usd, returnsUsd: usd, owedUsd: usd })
    .nullable(),
  /** Past usage that is collected once there is enough credit. */
  due: charges.nullable(),
  /** Credit held for videos, and when it returns at the latest. */
  videoHold: charges.extend({ releaseAt: instant }).nullable(),
  /** Work whose final price isn't known yet. */
  unmeasured: charges,
  /** Too little is left for one turn on the smallest model. */
  runOut: z.boolean(),
  /** The Hub's words when the invite's credit ended and nothing followed it. */
  starterEnded: z.string().nullable().default(null),
});

const plan = z.object({
  plan: z.enum(["free", "pro"]),
  members: count,
  paidSeats: count,
  /** Seats the owner's token holding pays for. */
  coveredSeats: count,
  memberLimit: z.number().int().positive(),
  pricing: z.object({
    seatUsd: usd,
    includedPerSeatUsd: usd,
    minimumTopUpUsd: usd,
    /** No page shows it. Released Settings 0.3.2 requires it, so the Hub
     * sends it until one release after Settings stops reading it. */
    usageMarkupPercent: count,
    freeMembers: z.number().int().positive(),
    /** Sites that Pro includes, and that a Team without it has. */
    sites: count,
    freeSites: count,
  }),
});

const subscription = z
  .object({
    status: z.enum([
      "active",
      "trialing",
      "past_due",
      "canceled",
      "incomplete",
      "incomplete_expired",
      "paused",
      "unpaid",
    ]),
    cancelAtPeriodEnd: z.boolean(),
    currentPeriodEnd: instant,
    /** Charged at an earlier price of Pro, which no longer gives Pro. */
    atOlderPrice: z.literal(true).optional(),
  })
  .nullable();

const refill = z.object({
  configuration: z
    .object({
      version: z.number().int().positive(),
      enabled: z.boolean(),
      thresholdUsd: usd,
      amountUsd: usd,
      turnedOffBy: z.enum(["dispute", "refund"]).nullable(),
    })
    .nullable(),
  /** The latest refill, if there was one. */
  attempt: z
    .object({
      status: z.enum([
        "prepared",
        "processing",
        "requires_action",
        "failed",
        "succeeded",
        "canceled",
      ]),
      usd,
      updatedAt: instant,
    })
    .nullable(),
});

const packSites = z.number().int().positive();
/** Room for Sites: what is used, and the packs that add to it. */
const sitePacks = z.object({
  used: count,
  limit: count,
  /** What the plan gives of the limit, and what the packs add. */
  included: count,
  fromPacks: count,
  /** Own domains, which bring the room for their Site along. */
  ownDomains: count.default(0),
  packs: z.array(
    z.object({
      id: z.string(),
      sites: packSites,
      /** Each month, from the Team's credit. */
      monthlyUsd: usd,
      /** When it renews or, once turned off, ends. */
      paidUntil: instant,
      renews: z.boolean(),
      returning: z.literal(true).optional(),
      undoAvailable: z.literal(true).optional(),
    }),
  ),
  /** Ended lately, because credit did not cover another month. */
  ended: z.array(
    z.object({ id: z.string(), sites: packSites, endedAt: instant }),
  ),
  /** What can be bought now, smallest first. */
  offers: z.array(
    z.object({ id: z.string(), sites: packSites, monthlyUsd: usd }),
  ),
});

const transaction = z.object({
  id: z.string(),
  usd,
  at: instant,
  /** What it went to, such as a model's name; null when not known. */
  used: z.string().nullable(),
});

const checkoutStatus = z.enum([
  "pending",
  "awaiting_fulfillment",
  "fulfilled",
  "failed",
]);

/**
 * The Billing page. Whatever can charge a card is a question: the host opens
 * Stripe or its own form and the person decides there. No answer holds a card,
 * an email address, or a payment provider's identifier or address.
 */
export const billingActions = {
  /** What can be bought and managed now. */
  availability: settingsRead(
    "billing.availability",
    noInput,
    z.object({
      creditCheckout: z.boolean(),
      subscriptionCheckout: z.boolean(),
      subscriptionManagement: z.boolean(),
      /** Stripe did not answer just now; what Fungi stores is still shown. */
      providerUnreachable: z.literal(true).optional(),
    }),
  ),
  credit: settingsRead("billing.credit", noInput, credit),
  plan: settingsRead("billing.plan", noInput, plan),
  subscription: settingsRead("billing.subscription", noInput, subscription),
  /**
   * The newest transactions first; both arrays share this page's cursor.
   * Returns are additive: an already-open older Settings keeps its known-kind
   * history rather than rejecting the whole page or misreporting a return.
   */
  transactions: settingsRead(
    "billing.transactions",
    z.strictObject({ cursor: z.string().min(1).max(1_024).optional() }),
    z.object({
      transactions: z.array(
        transaction.extend({
          kind: z.enum([
            "credit_purchase",
            "promotional_credit",
            "included_credit",
            "metered_usage",
            "site_pack",
            "site_domain",
            "credit_refund",
            "credit_disputed",
            "credit_dispute_lost",
          ]),
        }),
      ),
      sitePackReturns: z.array(
        transaction.extend({ kind: z.literal("site_pack_return") }),
      ),
      nextCursor: z.string().nullable(),
    }),
  ),
  refill: settingsRead("billing.refill", noInput, refill),
  /** Channel use over the last 30 days. */
  channels: settingsRead(
    "billing.channels",
    noInput,
    z.object({
      lines: z.array(
        z.object({
          id: z.string(),
          provider: z.string(),
          label: z.string(),
          usd,
          tokens: count,
          messages: count,
          blockedToolCalls: count,
        }),
      ),
    }),
  ),
  /** Whether the Team pays monthly for an App. */
  appSubscriptions: settingsRead(
    "billing.app-subscriptions",
    noInput,
    z.object({ subscribed: z.boolean() }),
  ),
  /**
   * What the asking person's token holding is doing, in the host's words. Null
   * where the host has nothing to say about holdings.
   */
  holderStatus: settingsRead(
    "billing.holder-status",
    noInput,
    z
      .discriminatedUnion("linked", [
        /** No wallet yet: the offer, beside the question `linkWallet`. */
        z.object({ linked: z.literal(false), text: z.string() }),
        z.object({
          linked: z.literal(true),
          text: z.string(),
          tone: z.enum(["neutral", "info", "success", "warning"]),
        }),
      ])
      .nullable(),
  ),
  /** The holder credit this Team received from the person asking. */
  holderCredit: settingsRead(
    "billing.holder-credit",
    noInput,
    z.object({
      /** Whether they get another month here, as far as the Hub can tell now. */
      renews: z.boolean(),
      months: z.array(
        z.object({
          /** The grant's own id, so it is listed once. */
          id: z.string(),
          grantedUsd: usd,
          startsAt: instant,
          endsAt: instant,
        }),
      ),
    }),
  ),
  /** The Team's included credit by grant, apart from what paid seats bring. */
  grants: settingsRead(
    "billing.grants",
    noInput,
    z.object({
      grants: z.array(
        z.object({
          id: z.string(),
          /** A gift is from Fungi; none of these reads as a purchase. */
          source: z.enum(["gift", "invite", "holder", "other"]),
          usd,
          spentUsd: usd,
          givenAt: instant,
          startsAt: instant,
          expiresAt: instant,
        }),
      ),
    }),
  ),
  /** What became of a payment the person just came back from. */
  checkout: settingsRead(
    "billing.checkout",
    z.strictObject({
      sessionId: z
        .string()
        .max(255)
        .regex(/^cs_[A-Za-z0-9_]+$/u),
    }),
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("credit"), status: checkoutStatus, usd }),
      z.object({
        kind: z.literal("subscription"),
        status: checkoutStatus,
        paidSeats: z.number().int().positive(),
      }),
    ]),
  ),
  sitePacks: settingsRead("billing.site-packs", noInput, sitePacks),
  /** Only the person's press in the host's window can return a pack. */
  undoSitePack: settingsQuestion(
    "billing.undo-site-pack",
    z.strictObject({ id: z.string().min(1).max(600) }),
    z.object({ returned: z.literal(true) }),
  ),
  /** Off, a pack ends with the month that is paid; until then it can be kept. */
  renewSitePack: settingsChange(
    "billing.renew-site-pack",
    z.strictObject({ id: z.string().min(1).max(600), renews: z.boolean() }),
    z.object({ renews: z.boolean() }),
  ),
  /** Pro stops at the end of the paid period. */
  cancelPro: settingsChange(
    "billing.cancel-pro",
    noInput,
    z.object({ cancelAtPeriodEnd: z.literal(true) }),
  ),
  /** Turning it on, or changing its amounts, is the question `setUpRefill`. */
  turnOffRefill: settingsChange(
    "billing.turn-off-refill",
    /** The version the person saw. */
    z.strictObject({ version: z.number().int().positive() }),
    refill,
  ),
  /** Opens Stripe to buy this much credit. */
  addCredit: settingsQuestion(
    "billing.add-credit",
    z.strictObject({ amountUsd: z.string().max(32) }),
  ),
  /** Opens Stripe to start Pro, with one seat for each member. */
  upgrade: settingsQuestion("billing.upgrade", noInput),
  /** Asks whether a cancelled Pro should renew after all. */
  keepPro: settingsQuestion("billing.keep-pro", noInput),
  /** Opens Stripe's page for the Team's card, invoices and App subscriptions. */
  paymentMethod: settingsQuestion("billing.payment-method", noInput),
  /** Opens the host's own window, which names the price and buys the pack. */
  buySitePack: settingsQuestion(
    "billing.buy-site-pack",
    z.strictObject({ offerId: z.string().min(1).max(64) }),
  ),
  /** Opens the host's own window for linking and unlinking wallets. */
  linkWallet: settingsQuestion("billing.link-wallet", noInput),
  /** Opens the host's own auto-refill form. */
  setUpRefill: settingsQuestion("billing.auto-refill", noInput),
} as const;
