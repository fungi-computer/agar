import * as z from "zod";
import { AppError } from "../errors.js";
import { thrownByHost } from "./app-error-restore.js";
import { disposeRpcValue, isDisposedRpcValue } from "./rpc-disposal.js";

/** What a Cap'n Web call resolves with, before the method's decoder runs. */
type RawReply = NonNullable<unknown> | null | undefined;

const callObservers = new WeakMap<
  WeakKey,
  {
    started: () => () => void;
    isHandle: (
      reply: NonNullable<unknown> | null | undefined,
    ) => reply is object;
    retained?: true;
    release?: () => void;
  }
>();

/**
 * Observe calls on this window's grant, including calls on retained handles.
 * The caller says what a returned handle is: this module ships with the first
 * download of pages that must not carry the RPC transport.
 */
export function observeHandleCalls(
  handle: WeakKey,
  started: () => () => void,
  isHandle: (reply: NonNullable<unknown> | null | undefined) => reply is object,
) {
  callObservers.set(handle, { started, isHandle });
}

/** What a call on a released handle says: the grant it came from was replaced. */
function retiredHandle(cause?: unknown) {
  return new AppError("The app's permissions changed while this was running", {
    cause,
    code: "DISCONNECTED",
    retryable: true,
  });
}

/** An AppError made of what a call rejected with, or null to keep that as it is. */
type RestoreError = (cause: unknown) => AppError | null;

/**
 * Bind a method to its receiver. When the receiver has been released (a
 * permission change replaces every grant) and the call fails without stating
 * its own cause, it rejects as DISCONNECTED rather than with the transport's
 * "already disposed" error. The call is always made first, so an owner that
 * answers a released handle with a specific refusal keeps that refusal.
 */
function whileCurrent(
  receiver: WeakKey,
  method: (...args: never[]) => PromiseLike<RawReply>,
  restored: RestoreError,
  name: string,
): (...args: never[]) => Promise<RawReply> {
  return async (...args) => {
    const observer = callObservers.get(receiver);
    const finish = observer?.started();
    try {
      const result = await method.apply(receiver, args);
      if (name === "close") {
        observer?.release?.();
        if (observer) observer.release = undefined;
      }
      // The upload's returned writer is a capability too: its write remains
      // busy until every byte has been acknowledged, not just until open ends.
      if (observer?.isHandle(result))
        callObservers.set(result, {
          started: observer.started,
          isHandle: observer.isHandle,
          retained: true,
        });
      return result;
    } catch (cause) {
      if (isDisposedRpcValue(receiver) && !statedCause.safeParse(cause).success)
        throw retiredHandle(cause);
      throw restored(cause) ?? cause;
    } finally {
      finish?.();
    }
  };
}

const rawMethod = z.function({ output: z.custom<PromiseLike<RawReply>>() });

/** A refusal that names its own cause, such as `revoked`; it is never replaced. */
const statedCause = z.object({ code: z.string() });

/**
 * A method hosts gained after release. Over RPC every name looks present, but
 * reading one the host lacks, without calling it, resolves undefined: the call
 * then answers null. Every failure of a method the host has stays a failure.
 */
function nullWhenMissing(
  receiver: WeakKey,
  property: PromiseLike<RawReply>,
  call: (...args: never[]) => PromiseLike<RawReply>,
) {
  return async (...args: never[]): Promise<RawReply> => {
    const found = await property;
    if (found === undefined) return null;
    disposeRpcValue(found);
    return await call.apply(receiver, args);
  };
}

const rawProperty = z.custom<PromiseLike<RawReply>>();

/**
 * A handle that the host gave this App. Its AppErrors are AppErrors here too,
 * with the words the host gave them.
 */
export function rpcHandleSchema<S extends z.ZodRawShape>(
  methods: S,
  /** Optional methods that answer null on a host released without them. */
  addedLater: readonly (keyof S & string)[] = [],
) {
  return boundHandleSchema(methods, addedLater, thrownByHost);
}

/**
 * A handle whose owner may be anyone, such as an App's own backend. What it
 * throws stays as it arrived: an AppError made of it here would let an App
 * state a failure, or a reason, that only a host may state.
 */
export function rpcForeignHandleSchema<S extends z.ZodRawShape>(
  methods: S,
  /** Optional methods that answer null on a host released without them. */
  addedLater: readonly (keyof S & string)[] = [],
) {
  return boundHandleSchema(methods, addedLater, () => null);
}

/** Cap'n Web stubs are callable proxies, not records. Select only owner methods
 * and bind their receiver before the maintained function schemas wrap them. */
function boundHandleSchema<S extends z.ZodRawShape>(
  methods: S,
  addedLater: readonly (keyof S & string)[],
  restored: RestoreError,
) {
  const methodsSchema = z.object(methods);
  const receiverSchema = z.instanceof(Object);
  const receivedMethodsSchema = z.object(
    Object.fromEntries(
      Object.keys(methods).map((name) => [name, z.unknown().optional()]),
    ),
  );
  return z.unknown().transform((value) => {
    const receiver = receiverSchema.parse(value);
    // A record view lets the object parser read a callable native stub without
    // enumerating, copying or changing that stub. Methods retain its receiver.
    const view: unknown = Object.create(receiver);
    const received = receivedMethodsSchema.parse(view);
    const observer = callObservers.get(receiver);
    // The maintained live-handle schema, not a guessed property on wire data,
    // establishes that this returned resource stays open until close/dispose.
    if (observer?.retained && "close" in methods)
      observer.release ??= observer.started();
    // A method the host did not provide stays absent, so a schema that
    // marks it optional accepts the handle and a required one still refuses.
    const boundMethods = Object.fromEntries(
      Object.entries(received).flatMap(([name, method]) => {
        if (method === undefined) return [];
        const call = rawMethod.parse(method);
        return [
          [
            name,
            whileCurrent(
              receiver,
              addedLater.includes(name)
                ? nullWhenMissing(receiver, rawProperty.parse(method), call)
                : call,
              restored,
              name,
            ),
          ],
        ];
      }),
    );
    return {
      ...methodsSchema.parse(boundMethods),
      /** Release the underlying RPC stub; call once the handle is done with. */
      [Symbol.dispose]() {
        try {
          disposeRpcValue(value);
        } finally {
          observer?.release?.();
          if (observer) observer.release = undefined;
        }
      },
    };
  });
}

/** Copy an owned data result through its domain decoder, then release the RPC
 * envelope. Live resources use their own handle schemas instead. */
export function rpcDataSchema<T>(result: z.ZodType<T>) {
  return z.unknown().transform((value) => {
    try {
      return result.parse(value);
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError("The capability returned malformed data", {
        cause,
        code: "PROTOCOL",
        retryable: false,
      });
    } finally {
      disposeRpcValue(value);
    }
  });
}

/** The promised reply: decoded, or a PROTOCOL AppError after releasing it. */
function rpcReply<T>(result: z.ZodType<T>) {
  return z.promise(
    z.unknown().transform((value) => {
      try {
        return result.parse(value);
      } catch (cause) {
        disposeRpcValue(value);
        if (cause instanceof AppError) throw cause;
        throw new AppError("The capability returned a malformed result", {
          cause,
          code: "PROTOCOL",
          retryable: false,
        });
      }
    }),
  );
}

/** Wrap an RPC method's result schema into a Zod function schema: the
 * decoded value resolves on success, and a malformed result is rethrown
 * as a PROTOCOL AppError after releasing the raw RPC envelope. */
export function rpcMethod<T>(result: z.ZodType<T>) {
  return z.function({ output: rpcReply(result) });
}

/** {@link rpcMethod} for a method whose positional arguments are typed. */
export function rpcMethodWith<
  T,
  const Args extends readonly [z.ZodType, ...z.ZodType[]],
>(result: z.ZodType<T>, input: Args) {
  return z.function({ input, output: rpcReply(result) });
}

/** A method that decodes and releases an empty RPC result. */
export const rpcVoid = rpcMethod(rpcDataSchema(z.void()));
