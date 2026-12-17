import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { appErrorCodes } from "./errors.js";

const ownedCode = Schema.Struct({
  code: Schema.Union([
    Schema.Literals(appErrorCodes),
    Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,63}$/)),
  ]),
});
/** An App and its command, such as `app_inkcap/save`; an App writes its own ids. */
const isPlainSubject = Schema.is(
  Schema.String.check(Schema.isPattern(/^[\w.-]{1,160}\/[\w.-]{1,160}$/)),
);
/**
 * A closed AppError code such as `COMMAND_NOT_DECLARED`, or an Agar-owned
 * refusal code such as `unavailable`; never free-form text.
 */
const failureCode = (cause: unknown): string | undefined => {
  const parsed = Schema.decodeUnknownOption(ownedCode)(cause);
  return Option.isSome(parsed) && cause instanceof Error
    ? parsed.value.code
    : undefined;
};

/**
 * Retain the original Agar failure without printing exception or request
 * data. The line names the operation and, when the failure carries one, its
 * owned code, so a console reader sees the cause without secrets or payloads.
 * A `subject` names the App command concerned and is printed only when it is
 * a plain `app/command` identifier.
 */
export function reportCatchFailure(
  operation: string,
  cause: unknown,
  subject?: string,
): void {
  const base = {
    source: "agar",
    operation,
    failureKind: cause instanceof Error ? "Error" : "NonErrorThrown",
  };
  const code = failureCode(cause);
  const entry = {
    ...base,
    ...(code !== undefined && { code }),
    ...(isPlainSubject(subject) && { subject }),
  };
  console.error(JSON.stringify(entry), Redacted.make(cause));
}
