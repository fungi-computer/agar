import type { AppFailureWire } from "../failure.js";

// Only local constructors and owned binding adapters can register provenance.
// A provider's Error.message or structural fields never establish ownership.
const failures = new WeakMap<Error, AppFailureWire>();
export function registerFailure(error: Error, failure: AppFailureWire): void {
  failures.set(error, failure);
}
export function localFailure(cause: unknown): AppFailureWire | undefined {
  return cause instanceof Error ? failures.get(cause) : undefined;
}
