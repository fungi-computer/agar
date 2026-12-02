import * as z from "zod";
import { RpcStub } from "@fungi.computer/capnweb";
import { rpcHandleSchema, rpcMethod, rpcVoid } from "./rpc-contract.js";

/** A per-request Fetch capability keeps Response bodies live until consumed. */
const fetchHandleSchema = rpcHandleSchema({
  fetch: rpcMethod(z.instanceof(Response)),
  close: rpcVoid,
});

/** Closing an already disconnected transport is completed cleanup, not a new RPC. */
export const rpcFetchHandleSchema = z.unknown().transform((value) => {
  const handle = fetchHandleSchema.parse(value);
  if (!(value instanceof RpcStub)) return handle;
  let disconnected = false;
  const ended = new Promise<void>((resolve) => {
    value.onRpcBroken(() => {
      disconnected = true;
      resolve();
    });
  });
  return {
    ...handle,
    close: async () => {
      if (disconnected) return;
      // The session owns disconnect reporting. A close acknowledgement racing
      // that teardown still has an owner; a live close failure still rejects.
      await Promise.race([handle.close(), ended]);
    },
  };
});
