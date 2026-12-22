import * as Schema from "effect/Schema";
import { boundedText } from "./decode.js";

/** Agent presentation provenance, never a permission or proof of human activation. */
export const agentOpenOrigin = Schema.optionalKey(Schema.Literal("agent"));
/**
 * The host's delivered presentation request. Agent provenance is informational:
 * neither this marker nor its absence proves human activation or grants authority.
 */
export const appOpenRequestSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("compose"),
    requestId: boundedText(160),
    text: Schema.String.pipe(Schema.check(Schema.isMaxLength(2_000))),
    origin: agentOpenOrigin,
  }),
  Schema.Struct({
    kind: Schema.Literal("navigate"),
    requestId: boundedText(160),
    params: Schema.Array(
      Schema.Struct({
        key: boundedText(64),
        value: boundedText(4_096),
      }),
    ).pipe(Schema.check(Schema.isMaxLength(16))),
    origin: agentOpenOrigin,
  }),
]);
