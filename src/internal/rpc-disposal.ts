import * as z from "zod";

const rpcOwnerSchema = z.custom<Partial<Disposable> & WeakKey>(
  (value) => value instanceof Object,
);
const disposerSchema = z.instanceof(Function).optional();

/** Release an owned Cap’n Web value without letting cleanup failure escape. */
export function disposeRpcValue(value: unknown): void {
  try {
    const owner = rpcOwnerSchema.safeParse(value).data;
    if (owner === undefined || disposedValues.has(owner)) return;
    disposedValues.add(owner);
    // Read the disposer; never ask whether it is there. A native RPC stub may
    // be a proxy with no `has` trap: it answers "no" and still returns it.
    disposerSchema.parse(owner[Symbol.dispose])?.call(owner);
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
