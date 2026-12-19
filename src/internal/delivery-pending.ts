import * as Schema from "effect/Schema";

/** The pending-delivery refusal shared by admission and the shell. */
export const appDeliveryPendingSchema = /* @__PURE__ */ Schema.Struct({
  code: /* @__PURE__ */ Schema.Literals(["DELIVERY_PENDING"]),
});

/** A conclusive capacity refusal; clients stop the automatic preparation loop. */
export const appDeliveryRefusedSchema = /* @__PURE__ */ Schema.Struct({
  code: /* @__PURE__ */ Schema.Literals(["DELIVERY_REFUSED"]),
  reason: /* @__PURE__ */ Schema.Literals([
    "capacity",
    "unfunded_capacity_full",
  ]),
});
/** Both delivery outcomes preserve their identity across host HTTP boundaries. */
export const appDeliveryErrorSchema = /* @__PURE__ */ Schema.Union([
  appDeliveryPendingSchema,
  appDeliveryRefusedSchema,
]);
