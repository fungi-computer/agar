import { RpcTarget } from "@fungi.computer/capnweb";
import type { AppFileRead } from "./files.js";
import * as z from "zod";
import { computerReadFile, computerImageResizeSchema } from "./computer.js";

/** A host's admitted native file request; preview failures remain raw Responses. */
export type ComputerReadFilePort = (
  query: URLSearchParams,
  init: { cache: RequestCache; signal: AbortSignal },
) => Promise<Response>;

/** Adapt the App's nested preview input to the shared flat HTTP file query. */
export class ComputerReadFileHost
  extends RpcTarget
  implements z.infer<typeof computerReadFile.schema>
{
  constructor(
    readonly read: ComputerReadFilePort,
    readonly signal?: AbortSignal,
  ) {
    super();
  }
  open(raw: unknown): Promise<AppFileRead> {
    const input = z
      .object({
        path: z.string(),
        resize: computerImageResizeSchema.optional(),
      })
      .parse(raw);
    const query = new URLSearchParams({ path: input.path });
    if (input.resize !== undefined) {
      for (const name of ["width", "quality", "format"] as const) {
        const value = input.resize[name];
        if (value !== undefined) query.set(name, String(value));
      }
    }
    return Promise.resolve(
      new ComputerFileRead(
        this.read,
        query,
        input.resize === undefined ? "no-store" : "default",
        this.signal,
      ),
    );
  }
}

class ComputerFileRead extends RpcTarget {
  readonly #controller = new AbortController();
  readonly #abort = () => {
    this.#controller.abort();
  };
  #response: Promise<Response> | undefined;
  constructor(
    readonly read: ComputerReadFilePort,
    readonly query: URLSearchParams,
    readonly cache: RequestCache,
    readonly mountSignal?: AbortSignal,
  ) {
    super();
    mountSignal?.addEventListener("abort", this.#abort, { once: true });
    if (mountSignal?.aborted) this.#abort();
  }
  response(): Promise<Response> {
    const response = (this.#response ??= this.read(this.query, {
      cache: this.cache,
      signal: this.#controller.signal,
    }).catch((cause: unknown) => {
      if (this.#response === response) this.#response = undefined;
      throw cause;
    }));
    return response;
  }
  close(): Promise<void> {
    this[Symbol.dispose]();
    return Promise.resolve();
  }
  [Symbol.dispose](): void {
    this.#abort();
    this.mountSignal?.removeEventListener("abort", this.#abort);
  }
}
