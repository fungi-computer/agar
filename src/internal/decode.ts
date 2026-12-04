import * as Schema from "effect/Schema";
import * as Result from "effect/Result";
import { flow } from "effect/Function";
import { AppError, type AppErrorCode } from "../errors.js";

export const boundedText = (maximum: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.check(Schema.isMaxLength(maximum)),
  );

/** Existing protocol decoder: maintained parsing, then owned domain projection. */
export function decoder<A, B>(
  schema: Schema.Codec<A>,
  project: (value: A) => B,
  code: AppErrorCode = "PROTOCOL",
) {
  return flow(
    Schema.decodeUnknownResult(schema, { onExcessProperty: "error" }),
    Result.match({
      onFailure: (cause) => {
        throw new AppError("The peer sent malformed protocol data", {
          cause,
          code,
          retryable: false,
        });
      },
      onSuccess: project,
    }),
  );
}
