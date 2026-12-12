import * as Schema from "effect/Schema";

/** The pending-delivery refusal shared by admission and the shell. */
export const appDeliveryPendingSchema = /* @__PURE__ */ Schema.Struct({
  code: /* @__PURE__ */ Schema.Literals(["DELIVERY_PENDING"]),
});

/** A conclusive capacity refusal; clients stop the automatic preparation loop. */
export const appDeliveryRefusedSchema = /* @__PURE__ */ Schema.Struct({
  code: /* @__PURE__ */ Schema.Literals(["DELIVERY_REFUSED"]),
  reason: /* @__PURE__ */ Schema.Literals(["capacity", "unfunded_capacity"]),
});
/** Both delivery outcomes preserve their identity across host HTTP boundaries. */
export const appDeliveryErrorSchema = /* @__PURE__ */ Schema.Union([
  appDeliveryPendingSchema,
  appDeliveryRefusedSchema,
]);

/** Host-owned capacity copy, shared with the SDK's error presentation. */
export const appDeliveryRefusedMessage =
  "Fungi is busy right now. Try opening the App again in a minute.";

/** Capacity copy for a Team whose funding admission is unfunded. */
export const unfundedAppDeliveryRefusedMessage =
  "Teams without credit share a few App slots, and they're all in use. Add credit, or try again in a minute.";
