import * as z from "zod";
import { defineCapability } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";
import * as Schema from "effect/Schema";

import type { CapabilityContract } from "./capabilities.js";

const httpsImage = z
  .string()
  .max(2_048)
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === "https:" && url.username === "" && url.password === ""
    );
  }, "Images must be public https URLs");

// Inline images are displayed with <img>, which never executes SVG script.
const inlineImage = z
  .string()
  .max(400_000)
  .regex(
    /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/u,
  );

/** A listing picture: a public https URL, or a small inline image. */
export const marketplaceImageSchema = z.union([httpsImage, inlineImage]);

/** Gallery shelves, in display order. */
export const marketplaceCategories = [
  "agents",
  "creative",
  "developer",
  "games",
  "productivity",
] as const;
export const marketplaceCategorySchema = Schema.Literals(marketplaceCategories);
export type MarketplaceCategory = Schema.Schema.Type<
  typeof marketplaceCategorySchema
>;

const text = (maximum: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.check(Schema.isMaxLength(maximum)),
  );

export const marketplacePriceSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("free") }),
  Schema.Struct({
    kind: Schema.Literals(["one-time", "monthly"]),
    currency: Schema.Literal("usd"),
    amountMinor: Schema.Number.pipe(
      Schema.check(Schema.isInt()),
      Schema.check(Schema.isGreaterThan(0)),
    ),
  }),
]);
export type MarketplacePrice = Schema.Schema.Type<
  typeof marketplacePriceSchema
>;

/**
 * One gallery entry as the viewing Team sees it. `availability` says what
 * acquiring it means: `included` Apps already ship with every Team,
 * `coming-soon` entries are not yet installable. `installed` is the Team's
 * current state, not an authority. `owned` says the Team may install it
 * without paying (again). `checkout` says the Team opened one it can still
 * finish (`open`), or paid and waits for Stripe's confirmation (`checking`).
 * An older host leaves both out.
 */
export const marketplaceListingSchema = Schema.Struct({
  listingId: text(128),
  appId: text(128),
  name: text(60),
  tagline: text(140),
  description: text(4_000),
  category: marketplaceCategorySchema,
  icon: Schema.NullOr(text(400_000)),
  screenshots: Schema.Array(
    Schema.Struct({ src: text(400_000), alt: text(160) }),
  ).pipe(Schema.check(Schema.isMaxLength(6))),
  price: marketplacePriceSchema,
  seller: Schema.Struct({
    kind: Schema.Literals(["platform", "creator"]),
    // Read with or without it. Kept when a host sends it: the Hub page decodes
    // this for installed Apps built to require it.
    accountId: Schema.optional(text(128)),
    name: text(80),
  }),
  availability: Schema.Literals(["available", "included", "coming-soon"]),
  installed: Schema.Boolean,
  owned: Schema.optional(Schema.Boolean),
  checkout: Schema.optional(Schema.Literals(["open", "checking"])),
  featured: Schema.Boolean,
});
export type MarketplaceListing = Schema.Schema.Type<
  typeof marketplaceListingSchema
>;

export const marketplaceBrowseResultSchema = Schema.Struct({
  listings: Schema.Array(marketplaceListingSchema).pipe(
    Schema.check(Schema.isMaxLength(200)),
  ),
  paid: Schema.Boolean,
  /** Whether the person looking may install; an older host leaves it out. */
  mayInstall: Schema.optional(Schema.Boolean),
});
export type MarketplaceBrowseResult = Schema.Schema.Type<
  typeof marketplaceBrowseResultSchema
>;

/** One catalog family: an ordinary App listing. */
export const decodeMarketplaceBrowseResult = Schema.decodeUnknownSync(
  marketplaceBrowseResultSchema,
);

export const marketplaceAcquisitionSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("installed"),
    listingId: text(128),
    appId: text(128),
  }),
  Schema.Struct({ kind: Schema.Literal("included"), listingId: text(128) }),
  Schema.Struct({
    kind: Schema.Literal("checkout"),
    listingId: text(128),
    url: Schema.String.pipe(
      Schema.check(
        Schema.makeFilter((value: string) => value.startsWith("https://")),
      ),
    ),
  }),
]);
export type MarketplaceAcquisition = Schema.Schema.Type<
  typeof marketplaceAcquisitionSchema
>;

/** Where an owner manages the Team's App subscriptions: a hosted https page. */
export const marketplaceSubscriptionPortalSchema = Schema.Struct({
  url: Schema.String.pipe(
    Schema.check(
      Schema.makeFilter((value: string) => value.startsWith("https://")),
    ),
  ),
});
export type MarketplaceSubscriptionPortal = Schema.Schema.Type<
  typeof marketplaceSubscriptionPortalSchema
>;

export type MarketplaceBrowseInput = Readonly<{
  query?: string;
  category?: MarketplaceCategory | null;
}>;

/** Read the Marketplace gallery as the Team that mounted this App. */
export const marketplaceBrowse: CapabilityContract<{
  list(input: MarketplaceBrowseInput): Promise<MarketplaceBrowseResult>;
}> = defineCapability(
  "marketplace.browse",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      list: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) => decodeMarketplaceBrowseResult(value)),
        ),
      ),
    }),
  ),
);

/**
 * Acquire a listing for the mounting Team. Free listings install at once;
 * paid listings return a hosted Checkout URL and install after payment.
 * The host re-checks Team authority and entitlement on every call.
 */
export const marketplacePurchase: CapabilityContract<{
  acquire(
    input: Readonly<{ listingId: string; requestId: string }>,
  ): Promise<MarketplaceAcquisition>;
  /**
   * Open the hosted page where the Team's owner changes or cancels its App
   * subscriptions. The host takes its page there itself and returns the URL.
   */
  manageSubscription(): Promise<MarketplaceSubscriptionPortal>;
}> = defineCapability(
  "marketplace.purchase",
  1,
  z.lazy(() =>
    rpcHandleSchema({
      acquire: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(marketplaceAcquisitionSchema)(value),
            ),
        ),
      ),
      manageSubscription: rpcMethod(
        rpcDataSchema(
          z
            .unknown()
            .transform((value) =>
              Schema.decodeUnknownSync(marketplaceSubscriptionPortalSchema)(
                value,
              ),
            ),
        ),
      ),
    }),
  ),
);

/** Anonymous discovery only; acquisition and launch still require Team admission. */
export async function browsePublicMarketplace(
  hubOrigin: string,
  category: MarketplaceCategory,
  request: typeof fetch = fetch,
): Promise<readonly MarketplaceListing[]> {
  const url = new URL("/api/public/marketplace/listings", hubOrigin);
  url.searchParams.set("category", category);
  const response = await request(url, {
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Marketplace is unavailable");
  const page = Schema.decodeUnknownSync(
    Schema.Struct({
      listings: Schema.Array(marketplaceListingSchema).pipe(
        Schema.check(Schema.isMaxLength(48)),
      ),
    }),
  )(await response.json());
  return page.listings;
}
