import * as Schema from "effect/Schema";

/** The pending-delivery refusal shared by admission and the shell. */
export const appDeliveryPendingSchema = /* @__PURE__ */ Schema.Struct({
  code: /* @__PURE__ */ Schema.Literals(["DELIVERY_PENDING"]),
});
