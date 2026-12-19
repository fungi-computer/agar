import type { RpcStub } from "@fungi.computer/capnweb";

import type { AppError } from "../errors.js";
import type { AppClientRpc } from "./protocol.js";

import { callRpc } from "./result.js";
import { parseVoidResult } from "./schemas.js";
import { appErrorData } from "../failure.js";

export async function disconnectHost(
  error: AppError | undefined,
  assertLive: () => void,
  options: {
    readonly client: RpcStub<AppClientRpc>;
    readonly onGracefulDisconnect: () => Promise<void>;
  },
  dispose: () => void,
): Promise<void> {
  assertLive();
  try {
    const data = error === undefined ? undefined : appErrorData(error);
    await callRpc(options.client.disconnect(data), parseVoidResult);
    await options.onGracefulDisconnect();
  } finally {
    dispose();
  }
}
