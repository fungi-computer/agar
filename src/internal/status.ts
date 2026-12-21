/** Status data crosses both RPC and the trusted shell's ordinary HTTP boundary. */
import * as Schema from "effect/Schema";
import { isUnsafeStatusCodeUnit } from "../status.js";
import {
  APP_STATUS_ITEMS_MAX,
  APP_STATUS_OPTIONS_MAX,
  APP_STATUS_TEXT_MAX,
  type AppStatusAction,
  type AppStatusItem,
} from "../ui.js";
import { boundedText, decoder } from "./decode.js";

function frozen<T>(value: T): Readonly<T> {
  return Object.freeze(value);
}

/** One line of plain text an App puts in host chrome. */
const statusText = (max: number) =>
  boundedText(max).pipe(
    Schema.check(
      Schema.makeFilter(
        (text: string) => {
          for (let index = 0; index < text.length; index += 1)
            if (isUnsafeStatusCodeUnit(text.charCodeAt(index))) return false;
          return true;
        },
        { message: "Expected one line of plain text" },
      ),
    ),
  );
const statusBase = {
  id: boundedText(64),
  text: statusText(APP_STATUS_TEXT_MAX),
  end: Schema.optionalKey(Schema.Boolean),
  priority: Schema.optionalKey(Schema.Literal("low")),
};
const statusCount = Schema.optionalKey(
  Schema.Number.pipe(
    Schema.check(Schema.isInt()),
    Schema.check(Schema.isBetween({ minimum: 0, maximum: 9_999 })),
  ),
);
const statusItemsSchema = Schema.Array(
  Schema.Union([
    Schema.Struct({
      ...statusBase,
      kind: Schema.Literal("text"),
      tone: Schema.optionalKey(
        Schema.Literals(["neutral", "success", "warning", "error"]),
      ),
    }),
    Schema.Struct({
      ...statusBase,
      kind: Schema.Literal("button"),
      icon: Schema.optionalKey(
        Schema.Literals(["folder", "ports", "processes", "access"]),
      ),
      count: statusCount,
      tone: Schema.optionalKey(
        Schema.Literals(["neutral", "success", "warning", "error"]),
      ),
      busy: Schema.optionalKey(Schema.Boolean),
      title: Schema.optionalKey(statusText(1_024)),
      disabled: Schema.optionalKey(Schema.Boolean),
      opens: Schema.optionalKey(Schema.Literal("dialog")),
      expanded: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({
      ...statusBase,
      kind: Schema.Literal("toggle"),
      pressed: Schema.Boolean,
    }),
    Schema.Struct({
      ...statusBase,
      kind: Schema.Literal("picker"),
      plural: statusText(APP_STATUS_TEXT_MAX),
      value: Schema.NullOr(boundedText(256)),
      placeholder: statusText(APP_STATUS_TEXT_MAX),
      disabled: Schema.optionalKey(Schema.Boolean),
      // A searchable resource picker carries the owner's complete directory;
      // the RPC body bounds it, unlike the short list of commands in a menu.
      options: Schema.Array(
        Schema.Struct({
          id: boundedText(256),
          text: statusText(APP_STATUS_TEXT_MAX),
        }),
      ).pipe(
        Schema.check(
          Schema.makeFilter(
            (options: readonly { id: string }[]) =>
              new Set(options.map((option) => option.id)).size ===
              options.length,
            { message: "Expected unique picker option ids" },
          ),
        ),
      ),
    }),
    Schema.Struct({
      ...statusBase,
      kind: Schema.Literal("menu"),
      count: statusCount,
      title: Schema.optionalKey(statusText(1_024)),
      options: Schema.Array(
        Schema.Struct({
          id: boundedText(64),
          text: statusText(APP_STATUS_TEXT_MAX),
          checked: Schema.optionalKey(Schema.Boolean),
          disabled: Schema.optionalKey(Schema.Boolean),
        }),
      ).pipe(
        Schema.check(Schema.isMaxLength(APP_STATUS_OPTIONS_MAX)),
        // An option id names one choice; repeats would make actions ambiguous.
        Schema.check(
          Schema.makeFilter(
            (options: readonly { readonly id: string }[]) =>
              new Set(options.map((option) => option.id)).size ===
              options.length,
            { message: "Expected unique status option ids" },
          ),
        ),
      ),
    }),
  ]),
).pipe(
  Schema.check(Schema.isMaxLength(APP_STATUS_ITEMS_MAX)),
  // Ids key the host's rendering and name actions; each names one item.
  Schema.check(
    Schema.makeFilter(
      (items: readonly { readonly id: string }[]) =>
        new Set(items.map((item) => item.id)).size === items.length,
      { message: "Expected unique status item ids" },
    ),
  ),
);

/** Both edges: one window's status items, bounded and copied. */
export const parseStatusItems = decoder(
  statusItemsSchema,
  (items): readonly AppStatusItem[] =>
    frozen(
      items.map((item) =>
        item.kind === "menu" || item.kind === "picker"
          ? frozen({
              ...item,
              options: frozen(item.options.map((option) => frozen(option))),
            })
          : frozen(item),
      ),
    ),
  "INVALID_ARGUMENT",
);
/** App edge: the status item the person used, as the host relays it. */
export const parseStatusAction = decoder(
  Schema.Struct({
    itemId: boundedText(64),
    optionId: Schema.optionalKey(boundedText(256)),
    anchor: Schema.optionalKey(
      Schema.Struct({
        start: Schema.Number.pipe(
          Schema.check(Schema.isBetween({ minimum: 0, maximum: 100_000 })),
        ),
        width: Schema.Number.pipe(
          Schema.check(Schema.isBetween({ minimum: 0, maximum: 100_000 })),
        ),
      }),
    ),
  }),
  (action): AppStatusAction =>
    frozen(
      action.anchor === undefined
        ? { ...action }
        : { ...action, anchor: frozen({ ...action.anchor }) },
    ),
  "INVALID_ARGUMENT",
);
