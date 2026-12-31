import * as z from "zod";

const id = z.string().min(1).max(256);
const requestId = id.refine(
  (value) => new TextEncoder().encode(value).byteLength <= 256,
);
const text = z
  .string()
  .min(1)
  .max(192 * 1024);

/**
 * One Agent's send input, shared by its tool and the guest-code broker.
 * A follow-up may open a conversation; steering requires an existing one.
 * Goal intent is interpreted by the receiving Agent's delegation owner.
 */
export const agentSendInputSchema = z.discriminatedUnion(
  "delivery",
  [
    z.strictObject({
      agentId: id,
      sessionId: id,
      requestId,
      text,
      delivery: z.literal("steer"),
    }),
    z.strictObject({
      agentId: id,
      sessionId: id.optional(),
      requestId,
      text,
      delivery: z.literal("followUp"),
      goal: z
        .union([z.string().min(1).max(4_000), z.literal(false)])
        .optional(),
    }),
  ],
  {
    error:
      'delivery is required: choose "followUp" to send follow-up work, or "steer" with an existing sessionId.',
  },
);
