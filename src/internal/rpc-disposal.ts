import * as z from "zod";
import * as Schema from "effect/Schema";

const rpcDisposalSchema = z.unknown().transform((value) => {
  const result = z.instanceof(Object).safeParse(value);
  if (!result.success) return undefined;
  const view: unknown = Object.create(result.data);
  const fields = Schema.decodeUnknownSync(
    Schema.Struct({
      [Symbol.dispose]: Schema.optional(Schema.instanceOf(Function)),
    }),
  )(view);
  return { owner: result.data, dispose: fields[Symbol.dispose] };
});

/** Release an owned Cap’n Web value without letting cleanup failure escape. */
export function disposeRpcValue(value: unknown): void {
  try {
    const disposal = rpcDisposalSchema.parse(value);
    if (disposal === undefined || disposedValues.has(disposal.owner)) return;
    disposedValues.add(disposal.owner);
    disposal.dispose?.call(disposal.owner);
  } catch (cause) {
    console.warn("RPC value disposal failed", cause);
  }
}

/** True once {@link disposeRpcValue} has released this value. */
export function isDisposedRpcValue(value: WeakKey): boolean {
  return disposedValues.has(value);
}

/** Own a Cap'n Web result until its decoded data has been copied. */
export function ownedRpcValue<T extends Partial<Disposable>>(
  value: T,
): Readonly<{ value: T }> & Disposable {
  return {
    value,
    [Symbol.dispose]() {
      disposeRpcValue(value);
    },
  };
}

const disposedValues = new WeakSet();
