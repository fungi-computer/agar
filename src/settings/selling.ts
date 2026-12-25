import * as z from "zod";
import { marketplaceCategories } from "../marketplace.js";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

const id = z.string().min(1).max(256);
const cents = z.number().int().nonnegative();

/** What an App costs in the Bazaar. */
const listingPrice = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("free") }),
  z.strictObject({
    kind: z.enum(["one-time", "monthly"]),
    currency: z.literal("usd"),
    /** In cents, from $0.50 to $100,000. */
    amountMinor: z
      .number("Enter a price in dollars.")
      .int()
      .min(50, "The lowest price is $0.50.")
      .max(100_000_00, "The highest price is $100,000."),
  }),
]);

const line = (maximum: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maximum)
    .regex(/^[^\p{Cc}]*$/u, "Control characters are not allowed");

/** What the person writes to sell one version of an App. */
export const listingInputSchema = z.strictObject({
  appId: id,
  /** The version buyers get; one the person was not shown is refused. */
  releaseId: id,
  name: line(60),
  tagline: line(140),
  description: z
    .string()
    .trim()
    .min(1)
    .max(4_000)
    .regex(
      /^[^\p{Cc}]*(?:\n[^\p{Cc}]*)*$/u,
      "Only line breaks are allowed as control characters",
    ),
  category: z.enum(marketplaceCategories),
  price: listingPrice,
});

/** What the Selling pages ask their host for. */
export const sellingActions = {
  /** Whether payouts are set up, and what the host keeps of a sale. */
  status: settingsRead(
    "selling.status",
    noInput,
    z.object({
      payouts: z.enum(["not_started", "pending", "restricted", "verified"]),
      /** Whether Stripe has an account to look at. */
      hasStripeAccount: z.boolean(),
      /** Whether anything can be sold for money here. */
      paid: z.boolean(),
      /** Hundredths of a percent; null while nothing can be sold for money. */
      platformFeeBasisPoints: z.number().int().min(0).max(10_000).nullable(),
    }),
  ),
  /** The Team's own Apps: the published ones and how each is listed. */
  apps: settingsRead(
    "selling.apps",
    noInput,
    z.object({
      /** The reads for those steps that failed; their steps are left out. */
      unavailable: z
        .array(
          z.object({
            /** What could not be read, as a person knows it. */
            part: z.string(),
            /** Why, in words for a person. */
            cause: z.string(),
          }),
        )
        .optional(),
      /** Owned Apps with a step to take on App releases before or after selling. */
      steps: z.array(
        z.object({
          appId: id,
          name: z.string(),
          icon: z.string().nullable(),
          roles: z.array(z.string()),
          /** What the App needs next: a build, an address, its address back, or the installed version. */
          step: z.enum(["build", "address", "offline", "newer"]),
          releasesUrl: z.url(),
        }),
      ),
      apps: z.array(
        z.object({
          appId: id,
          name: z.string(),
          icon: z.string().nullable(),
          roles: z.array(z.string()),
          stableRoute: z.string(),
          releaseId: id,
          /** Whether the App has its address; a listing can outlive it. */
          online: z.boolean(),
          listing: z
            .object({
              name: z.string(),
              tagline: z.string(),
              description: z.string(),
              category: z.enum(marketplaceCategories),
              price: listingPrice,
              status: z.enum(["listed", "unlisted"]),
              /** The version buyers get. */
              releaseId: id,
              salesCount: cents,
              /** The host took it off, so the seller can't put it back. */
              removedByModeration: z.boolean(),
            })
            .nullable(),
        }),
      ),
    }),
  ),
  /** Sales, newest first, one page at a time. */
  sales: settingsRead(
    "selling.sales",
    z.strictObject({ cursor: z.string().min(1).max(128).nullable() }),
    z.object({
      sales: z.array(
        z.object({
          purchaseId: id,
          listingName: z.string(),
          amountMinor: cents,
          platformFeeMinor: cents,
          status: z.enum(["paid", "refunded"]),
          at: z.number().int().nonnegative(),
        }),
      ),
      next: z.string().nullable(),
    }),
  ),
  /** Put one App in the Bazaar. */
  list: settingsChange("selling.list", listingInputSchema, noInput),
  /**
   * Change what new buyers of a listed App get and pay. Whoever has it keeps
   * the version and the price they have.
   */
  change: settingsChange("selling.change", listingInputSchema, noInput),
  /** Whether one of the Team's Apps is in the Bazaar; null when it never was. */
  offer: settingsRead(
    "selling.offer",
    z.strictObject({ appId: id }),
    z.object({
      offer: z
        .object({
          name: z.string(),
          status: z.enum(["listed", "unlisted"]),
          removedByModeration: z.boolean(),
        })
        .nullable(),
    }),
  ),
  /** Take an App off the Bazaar; whoever has it keeps it. */
  takeOff: settingsChange(
    "selling.take-off",
    z.strictObject({ appId: id }),
    noInput,
  ),
  /** Put it back, at the price and with the text it had. */
  putBack: settingsChange(
    "selling.put-back",
    z.strictObject({ appId: id }),
    noInput,
  ),
  /** Give a buyer their money back. */
  refund: settingsQuestion(
    "selling.refund",
    z.strictObject({ purchaseId: id }),
  ),
  /** Set up or finish payouts at Stripe. */
  setUpPayouts: settingsQuestion("selling.set-up-payouts", noInput),
  /** Look at the Stripe account. */
  openStripe: settingsQuestion("selling.open-stripe", noInput),
};
