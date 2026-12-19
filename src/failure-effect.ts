import { registerFailure } from "./internal/failure-owned.js";
import * as Data from "effect/Data";
import { AppFailureCodec, type AppFailureWire } from "./failure.js";

/** Backend-only typed error. Its fields are the canonical Zod wire output. */
export class AppFailure extends Data.TaggedError("AppFailure")<
  Omit<AppFailureWire, "reason"> &
    Pick<AppFailureWire, "reason"> & {
      readonly message: string;
      readonly cause?: unknown;
    }
> {
  constructor(failure: AppFailureWire, options?: ErrorOptions) {
    const value = AppFailureCodec.toData(failure);
    super({
      ...value,
      message: AppFailureCodec.toRpcError(value).message,
      ...(options?.cause !== undefined && { cause: options.cause }),
    });
    registerFailure(this, value);
  }
}
