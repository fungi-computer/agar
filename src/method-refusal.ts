import * as z from "zod";
import type { WhistleJsonValue } from "@fungi.computer/whistle";

/**
 * The closed vocabulary an App method may refuse with. Each code names one
 * caller-visible outcome; the host owns how it is presented (see
 * {@link appMethodRefusalStatus}).
 */
export const appMethodRefusalCodes = [
  "invalid",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
] as const;
/** One of {@link appMethodRefusalCodes}. */
export type AppMethodRefusalCode = (typeof appMethodRefusalCodes)[number];

/** HTTP status for each refusal code, shared by every host and App route. */
export const appMethodRefusalStatus = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unavailable: 503,
} as const satisfies Record<AppMethodRefusalCode, number>;

/** Bound on the App-authored refusal message that reaches callers. */
export const maxAppMethodRefusalMessage = 500;

/** Said for a refusal that was given no words. */
export const unstatedRefusal =
  "This was refused without a reason. That's our fault. Try again.";

/** A refusal's words, always ones a caller will accept: a host drops a whole
 * refusal whose message is empty or over the bound. */
function boundedMessage(message: string): string {
  const said = message.trim();
  if (said === "") return unstatedRefusal;
  if (said.length <= maxAppMethodRefusalMessage) return said;
  const space = said.lastIndexOf(" ", maxAppMethodRefusalMessage - 1);
  // An early space before one long path would leave next to nothing.
  const end =
    space > maxAppMethodRefusalMessage / 2
      ? space
      : maxAppMethodRefusalMessage - 1;
  return `${said.slice(0, end).trimEnd()}\u2026`;
}

/**
 * An App method's declared domain refusal. A handler throws it to decline a
 * call; the generated method boundary returns it as a typed
 * {@link AppMethodReply} instead of an execution failure. Its message is
 * caller-facing App copy, so it must not carry private data.
 */
export class AppMethodRefusal extends Error {
  readonly code: AppMethodRefusalCode;
  /** It was given no words, so the generated method boundary logs it. */
  readonly unstated: boolean;

  constructor(code: AppMethodRefusalCode, message: string) {
    super(boundedMessage(message));
    this.name = "AppMethodRefusal";
    this.code = code;
    this.unstated = message.trim() === "";
  }
}

/**
 * A refusal for a fault of ours, one the caller cannot cause or repair: they
 * read what did not happen, and the generated method boundary logs `detail`
 * with the App, method and Team as `app_method_fault`.
 */
export class AppMethodFault extends AppMethodRefusal {
  readonly detail: string;

  constructor(code: AppMethodRefusalCode, outcome: string, detail: string) {
    super(code, `Something went wrong on our side, so ${outcome}. Try again.`);
    this.detail = detail;
  }
}

/** A refused call as a host's HTTP method route answers it. */
export const appMethodDeclineSchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    error: z.enum(appMethodRefusalCodes),
    message: z.string().min(1).max(maxAppMethodRefusalMessage),
  }),
);

/** The App's own refusal in an HTTP answer, or undefined when the status and
 * body are anything else. */
export function decodeAppMethodDeclineBody(
  status: number,
  body: unknown,
): z.output<typeof appMethodDeclineSchema> | undefined {
  const parsed = appMethodDeclineSchema.safeParse(body);
  return parsed.success && status === appMethodRefusalStatus[parsed.data.error]
    ? parsed.data
    : undefined;
}

/** A refused call as it crosses the generated method boundary. */
export const appMethodRefusedReplySchema = /* @__PURE__ */ z.lazy(() =>
  z.strictObject({
    kind: z.literal("refused"),
    code: z.enum(appMethodRefusalCodes),
    message: z.string().min(1).max(maxAppMethodRefusalMessage),
  }),
);
/** A decoded {@link appMethodRefusedReplySchema} value. */
export type AppMethodRefusedReply = z.output<
  typeof appMethodRefusedReplySchema
>;

/** Every generated App method RPC answers with exactly one of these. */
export const appMethodReplySchema = /* @__PURE__ */ z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("ok"), value: z.json() }),
    appMethodRefusedReplySchema,
  ]),
);
/** A decoded {@link appMethodReplySchema} value; the result is read-only JSON. */
export type AppMethodReply =
  Readonly<{ kind: "ok"; value: WhistleJsonValue }> | AppMethodRefusedReply;
