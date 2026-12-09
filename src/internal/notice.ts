/** Notice data crosses RPC from the App and back; decoded once at each edge. */
import * as Schema from "effect/Schema";
import {
  NOTICE_ACTION_LABEL_MAX,
  NOTICE_ACTIONS_MAX,
  NOTICE_CAUSE_MAX,
  NOTICE_KEY_MAX,
  NOTICE_REFERENCE_MAX,
  messageNotice,
  NOTICE_TITLE_MAX,
  noticeLine,
  type LiveNotice,
  type NoticeActivation,
  type NoticeInput,
} from "../notices.js";
import { boundedText, decoder } from "./decode.js";

function frozen<T>(value: T): Readonly<T> {
  return Object.freeze(value);
}

const noticeSchema = Schema.Struct({
  tone: Schema.Literals(["error", "warning", "success", "info", "progress"]),
  title: boundedText(NOTICE_TITLE_MAX),
  cause: Schema.optionalKey(boundedText(NOTICE_CAUSE_MAX)),
  reference: Schema.optionalKey(boundedText(NOTICE_REFERENCE_MAX)),
  key: Schema.optionalKey(boundedText(NOTICE_KEY_MAX)),
  reach: Schema.optionalKey(Schema.Literals(["app", "desktop"])),
  actions: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: boundedText(NOTICE_KEY_MAX),
        label: boundedText(NOTICE_ACTION_LABEL_MAX),
      }),
    ).pipe(
      Schema.check(Schema.isMaxLength(NOTICE_ACTIONS_MAX)),
      Schema.check(
        Schema.makeFilter(
          (actions: readonly { readonly id: string }[]) =>
            new Set(actions.map((action) => action.id)).size === actions.length,
          { message: "Expected unique notice action ids" },
        ),
      ),
    ),
  ),
});

/**
 * Both edges: one App notice, bounded and copied. Actions answer by key, so a
 * notice without a key keeps none.
 */
export const parseNotice = decoder(
  noticeSchema,
  (notice): NoticeInput => {
    const { actions, ...rest } = notice;
    const copy: { -readonly [K in keyof NoticeInput]: NoticeInput[K] } = rest;
    if (notice.key !== undefined && actions !== undefined && actions.length > 0)
      copy.actions = frozen(actions.map((action) => frozen(action)));
    return frozen(copy);
  },
  "INVALID_ARGUMENT",
);

/** App edge: a notice key, to resolve it. */
export const parseNoticeKey = decoder(
  boundedText(NOTICE_KEY_MAX),
  (key) => key,
  "INVALID_ARGUMENT",
);

/** App edge: the notice action the person used, as the host relays it. */
export const parseNoticeActivation = decoder(
  Schema.Struct({
    key: boundedText(NOTICE_KEY_MAX),
    actionId: boundedText(NOTICE_KEY_MAX),
  }),
  (activation): NoticeActivation => frozen(activation),
  "INVALID_ARGUMENT",
);

/** The protocol 2 to 4 toast wire. */
export type LegacyToast = Readonly<{
  message: string;
  tone?: "error" | "info" | "success" | "warning";
}>;

/**
 * Protocol 2 to 4 Apps send a bare toast. This is the one place that reads
 * that shape: it is decoded here and handed on as a notice, never as an API.
 */
export const parseLegacyToast = decoder(
  Schema.Struct({
    message: boundedText(512),
    tone: Schema.optionalKey(
      Schema.Literals(["info", "success", "warning", "error"]),
    ),
  }),
  (toast): NoticeInput =>
    // Old hosts drew every toast on the desktop, so it still reaches the desktop.
    frozen(messageNotice(toast.message, toast.tone, { reach: "desktop" })),
  "INVALID_ARGUMENT",
);

/** The bare toast a protocol 2 to 4 host understands, for a protocol 5 App. */
export function legacyToastFor(
  notice: NoticeInput | LiveNotice,
  /** The App's name as the host knows it, put before the words. */
  sender?: string,
): LegacyToast {
  const repeated =
    "count" in notice && notice.count > 1 ? ` (x${String(notice.count)})` : "";
  const line = `${noticeLineBounded(notice)}${repeated}`;
  return frozen({
    message:
      sender === undefined || sender === ""
        ? line
        : `${sender}: ${line}`.slice(0, 512),
    tone: notice.tone === "progress" ? "info" : notice.tone,
  });
}

function noticeLineBounded(notice: NoticeInput | LiveNotice): string {
  const line = noticeLine(notice);
  return line.length <= 512 ? line : `${line.slice(0, 511).trimEnd()}…`;
}
