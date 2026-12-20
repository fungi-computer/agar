import * as z from "zod";

const categories = [
  "InferenceUpstreamError",
  "AiInternalError",
  "TypeError",
  "AbortError",
  "TimeoutError",
  "Error",
] as const;
/** Why a provider call failed, in the closed set Prints can explain. */
const mediaProviderReasons = [
  "credits_exhausted",
  "content_refused",
  "reference_refused",
  "reference_has_real_person",
  "invalid_input",
  "rate_limited",
  "provider_unavailable",
  "remote_binding_disabled",
  "timeout",
  "spending_limit",
] as const;
/** Why the host's own media service failed before or around the provider. */
const mediaServiceFailures = [
  "invalid_request",
  "unauthorized",
  "unavailable",
  "rate_limited",
  "too_large",
  "unreachable",
  "invalid_response",
  /** The service was interrupted partway; whether the output existed is unknown. */
  "interrupted",
  /** The output was generated but could not be stored. */
  "not_saved",
] as const;
/** Longest provider sentence kept; the host decodes it before it crosses. */
export const mediaProviderDetailMax = 160;
const providerCodeBounds = { minimum: 0, maximum: 99_999 };
const responseStatusBounds = { minimum: 0, maximum: 599 };

/** Names emitted by the maintained Workers AI boundary, never arbitrary names. */
export const mediaProviderErrorCategorySchema = z.enum(categories);

/** One canonical Zod grammar for safe provider facts across Media transports. */
export const mediaProviderDiagnosticSchema = z.union([
  z.strictObject({
    category: z.enum(categories),
    code: z
      .number()
      .int()
      .min(providerCodeBounds.minimum)
      .max(providerCodeBounds.maximum)
      .nullable(),
    reason: z.enum(mediaProviderReasons).optional(),
    detail: z.string().max(mediaProviderDetailMax).optional(),
  }),
  z.strictObject({
    category: z.literal("result_download"),
    status: z
      .number()
      .int()
      .min(responseStatusBounds.minimum)
      .max(responseStatusBounds.maximum),
  }),
  z.strictObject({
    category: z.literal("media_service"),
    failure: z.enum(mediaServiceFailures),
  }),
]);
