import * as z from "zod";
import { defineCapability } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";

import type { CapabilityContract } from "./capabilities.js";

/** US dollars as a plain decimal such as `"12.70"`, exact to the fifth place. */
const usd = z
  .string()
  .max(20)
  .regex(/^(?:0|[1-9]\d*)(?:\.\d{1,5})?$/u);
const instant = z.number().int().nonnegative();

/** The plan, and until when what the Team paid for lasts. */
const teamPlanSchema = z.discriminatedUnion("name", [
  /** No monthly fee; the Team pays for what it uses. */
  z.strictObject({ name: z.literal("free") }),
  z.strictObject({
    name: z.literal("pro"),
    /**
     * `active` renews at `periodEnd`, `ending` was cancelled and stops there,
     * `payment_failed` is paused until its payment succeeds.
     */
    state: z.enum(["active", "ending", "payment_failed"]),
    /** Unix epoch milliseconds; null when the plan has no paid period. */
    periodEnd: instant.nullable(),
  }),
]);

/** Purchases, invite and included credit add credit; the rest take it away. */
const teamTransactionSchema = z.strictObject({
  kind: z.enum([
    "credit_purchase",
    "promotional_credit",
    "included_credit",
    "metered_usage",
    "credit_refund",
    "credit_disputed",
    "credit_dispute_lost",
  ]),
  usd,
  at: instant,
});

/**
 * What the billing rail shows an App about its Team. It never holds a card,
 * a name, an email address or a payment provider's identifier.
 */
export const teamBillingSchema = z.strictObject({
  /** Credit the Team can spend now. */
  availableUsd: usd,
  /** Credit set aside for work whose final price isn't known yet. */
  onHoldUsd: usd,
  plan: teamPlanSchema,
  /** The most recent transactions, newest first. */
  transactions: z.array(teamTransactionSchema).max(20),
});
export type TeamBilling = z.output<typeof teamBillingSchema>;

/**
 * The billing rail: read the Team's credit, plan and recent transactions. The
 * host re-checks the App's grant and the person's own right on every call. An
 * App changes nothing here; `app.ui.openTeamBilling()` opens Fungi's own
 * screen, where the person adds credit or changes the plan.
 */
export const billingRead: CapabilityContract<{
  read(): Promise<TeamBilling>;
}> = defineCapability(
  "billing.read",
  1,
  z.lazy(() =>
    rpcHandleSchema({ read: rpcMethod(rpcDataSchema(teamBillingSchema)) }),
  ),
);
