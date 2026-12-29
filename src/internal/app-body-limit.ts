/**
 * The largest body of a signed-in member's App call, on every host. It fits
 * every later hop: a hosted shard reads a saved file back as Base64 in a
 * 256 KiB reply, about 192 KiB of bytes. Agents, keys and visitors have less.
 */
export const appCallInputMaxBytes = 188 * 1024;

/**
 * The largest request body an App sends to an Agent, for the page shell that
 * carries it and the host that reads it. It is above the largest message
 * (session-wire's `maximumPromptBytes`), so the message rule decides.
 */
export const maxAgentRequestBytes = 2 * 1024 * 1024;

/** Names the limit on a `request_too_large` answer; older hosts send none. */
export const appBodyLimitHeader = "Fungi-Body-Limit";

/** The headers every `request_too_large` answer carries. */
export const appBodyLimitHeaders = (limit = appCallInputMaxBytes) => ({
  [appBodyLimitHeader]: String(limit),
});

/** What was sent, and the most the host takes when it said. */
export type AppBodySize = Readonly<{ bytes: number; limit?: number }>;

const kilobytes = (bytes: number) => `${bytes.toLocaleString("en-US")} KB`;

/**
 * The one sentence for a body over the limit. The size rounds up and the limit
 * down, so one byte over never reads as two equal numbers.
 */
export function appBodySizeMessage(
  subject: string,
  { bytes, limit }: AppBodySize,
  done: "saved" | "sent" = "sent",
): string {
  const size = `${subject} is ${kilobytes(Math.ceil(bytes / 1024))}`;
  return limit === undefined || bytes <= limit
    ? `${size}, which is more than this host accepts in one go.`
    : `${size}. The most that can be ${done} in one go is ${kilobytes(Math.floor(limit / 1024))}.`;
}

/**
 * The `413` an Agent door answers, in the Session's own failure shape. A body
 * sent without its length is refused before its size is known.
 */
export function agentRequestTooLarge(bytes?: number): Response {
  const limit = maxAgentRequestBytes;
  return Response.json(
    {
      _tag: "ShiitakeError",
      boundary: "runtime",
      cause: "rejected",
      message:
        bytes === undefined
          ? `This message is over ${kilobytes(limit / 1024)}, the most that can be sent in one go.`
          : appBodySizeMessage("This message", { bytes, limit }),
    },
    { status: 413 },
  );
}

/**
 * The request with its body read under the Agent limit, or the refusal. Both
 * hosts call it before anything else reads the body.
 */
export async function boundedAgentRequest(
  request: Request,
): Promise<Request | Response> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxAgentRequestBytes) return agentRequestTooLarge(declared);
  if (request.body === null) return request;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxAgentRequestBytes) {
      await reader.cancel();
      return agentRequestTooLarge();
    }
    chunks.push(new Uint8Array(value));
  }
  return new Request(request, {
    method: request.method,
    body: await new Blob(chunks).arrayBuffer(),
  });
}
