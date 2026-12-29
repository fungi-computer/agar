/** Git smart-HTTP packet grammar shared by host doors and CAS writers. */
import type {
  GitPushVerdict,
  GitRefUpdate,
  GitExchangeResponse,
} from "./git.js";
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const ZERO = "0".repeat(40);
const pushDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
class InvalidPushRequest extends Error {
  constructor(
    message: string,
    options?: ErrorOptions,
    readonly reason: "unparsable" | "push-cert" | "too-many" = "unparsable",
  ) {
    super(message, options);
  }
}

/** A push that names HEAD: decoded whole, so a host can refuse it in words. */
class PushedHead extends InvalidPushRequest {
  constructor(
    readonly updates: readonly GitRefUpdate[],
    readonly capabilities: readonly string[],
  ) {
    super("Git push names HEAD, not a branch");
  }
}

/** Strict command and report headers must be hexadecimal. */
function packetHeader(
  bytes: Uint8Array,
  offset: number,
  strict: boolean,
): number {
  const header = decoder.decode(bytes.subarray(offset, offset + 4));
  if (strict && !/^[0-9a-f]{4}$/iu.test(header))
    throw new InvalidPushRequest("Invalid Git push packet");
  return Number.parseInt(header, 16);
}

/** Decode one packet's framing without consuming payload or a following pack. */
function packetLength(
  bytes: Uint8Array,
  offset: number,
  strict: boolean,
): number | null {
  const length = packetHeader(bytes, offset, strict);
  if (Number.isNaN(length)) return null;
  if (strict && length === 1)
    throw new InvalidPushRequest("Unsupported Git push delimiter");
  if (length <= 1) return length;
  if (length < 4 || length > 65520 || offset + length > bytes.length) {
    if (strict) throw new InvalidPushRequest("Truncated Git push packet");
    return null;
  }
  return length;
}

/** Bound packet counts before command or report decoding. */
function packetContent(
  bytes: Uint8Array,
  offset: number,
  length: number,
  count: number,
  strict: boolean,
  packetLimit: number,
): Uint8Array {
  if (strict && count >= packetLimit)
    throw new InvalidPushRequest(
      "Too many Git push commands",
      undefined,
      "too-many",
    );
  return bytes.subarray(offset + 4, offset + length);
}

/** Split pkt-lines from the start of `bytes`; stops at the first flush when asked. */
function packetSection(
  bytes: Uint8Array,
  stopAtFlush: boolean,
  strict = false,
  packetLimit = 256,
) {
  const lines: Uint8Array[] = [];
  let offset = 0;
  let flushed = false;
  while (offset + 4 <= bytes.length) {
    const length = packetLength(bytes, offset, strict);
    if (length === null) break;
    if (length <= 1) {
      offset += 4;
      if (stopAtFlush && length === 0) {
        flushed = true;
        break;
      }
      continue;
    }
    lines.push(
      packetContent(bytes, offset, length, lines.length, strict, packetLimit),
    );
    offset += length;
  }
  if (strict && !flushed)
    throw new InvalidPushRequest("Git push command section has no flush");
  return { lines, rest: bytes.subarray(offset) };
}

/** Split pkt-lines using the same framing owner as receive-pack ingress. */
export function readPacketLines(
  bytes: Uint8Array,
  stopAtFlush: boolean,
  strict = false,
  packetLimit = 256,
): Uint8Array[] {
  return packetSection(bytes, stopAtFlush, strict, packetLimit).lines;
}

/** Encode one UTF-8 text packet with its byte-counted four-byte Git header. */
export function pktLine(text: string): string {
  return (encoder.encode(text).length + 4).toString(16).padStart(4, "0") + text;
}

const COMMAND = /^([0-9a-f]{40}) ([0-9a-f]{40}) (HEAD|refs\/[^\s\0]+)$/iu;
/** A shallow client's graft boundary, sent before its commands
 * (pack-protocol `update-request = *shallow command-list`). */
const SHALLOW = /^shallow [0-9a-f]{40}\n?$/iu;

/** What a client sends before its pack. */
type PushRequest = Readonly<{
  commands: readonly GitRefUpdate[];
  capabilities: readonly string[];
  pack: Uint8Array;
}>;

/** Decode exactly the command and optional capability fields supplied by the client. */
function pushFields(raw: Uint8Array): readonly string[] {
  let text: string;
  try {
    text = pushDecoder.decode(raw);
  } catch (cause) {
    throw new InvalidPushRequest("Invalid Git push command encoding", {
      cause,
    });
  }
  const fields = text.replace(/\n$/u, "").split("\0");
  if (fields.length > 2)
    throw new InvalidPushRequest("Invalid Git push command capabilities");
  return fields;
}

function refCommand(line: string): GitRefUpdate {
  const match = COMMAND.exec(line);
  if (!match) {
    const signed = line.startsWith("push-cert");
    throw new InvalidPushRequest(
      signed ? "Unsupported push-cert command" : "Unsupported Git push command",
      undefined,
      signed ? "push-cert" : "unparsable",
    );
  }
  const [, before = ZERO, after = ZERO, ref = ""] = match;
  return { before: before.toLowerCase(), after: after.toLowerCase(), ref };
}

function pushCapabilities(
  caps: string | undefined,
  commandIndex: number,
): string[] | undefined {
  if (caps === undefined) return undefined;
  if (commandIndex !== 0)
    throw new InvalidPushRequest(
      "Git push capabilities must accompany the first command",
    );
  const capabilities = caps.split(" ").filter(Boolean);
  if (
    capabilities.some(
      (capability) =>
        capability === "push-cert" || capability.startsWith("push-cert="),
    )
  )
    throw new InvalidPushRequest(
      "Signed Git pushes (push-cert) are not supported",
      undefined,
      "push-cert",
    );
  return capabilities;
}

/** The ref commands a client sends before its pack, and its capabilities. */
function pushRequest(body: Uint8Array): PushRequest {
  const commands: GitRefUpdate[] = [];
  let capabilities: string[] = [];
  const { lines, rest: pack } = packetSection(body, true, true);
  // A push from a shallow repository (for example a `--depth 1` clone)
  // names its graft boundaries first; the server only needs the commands.
  const first = lines.findIndex((line) => !SHALLOW.test(decoder.decode(line)));
  for (const raw of first === -1 ? [] : lines.slice(first)) {
    const [line = "", caps] = pushFields(raw);
    const command = refCommand(line);
    const nextCapabilities = pushCapabilities(caps, commands.length);
    commands.push(command);
    if (nextCapabilities !== undefined) capabilities = nextCapabilities;
  }
  if (commands.length === 0)
    throw new InvalidPushRequest("Empty Git push command section");
  if (commands.some(({ ref }) => ref === "HEAD"))
    throw new PushedHead(commands, capabilities);
  return { commands, capabilities, pack };
}

/** Complete report-status, including v2 rewritten reference identities. */
export type ReceivePackReport = Readonly<{
  sourceRef: string;
  ref: string;
  commit: string | null;
  previous: string | null;
}>;

/** Reports end at their flush; unlike requests they cannot carry a following pack. */
function reportPackets(bytes: Uint8Array): Uint8Array[] {
  const packets = readPacketLines(bytes, true, true, 16_384);
  const consumed = packets.reduce(
    (length, packet) => length + packet.byteLength + 4,
    4,
  );
  if (consumed !== bytes.byteLength)
    throw new InvalidPushRequest("Unexpected bytes after Git report");
  return packets;
}

/** A complete successful unpack is required before any accepted ref is trusted. */
export function readReceivePackReport(
  response: Uint8Array,
  sideBand: boolean,
  reportV2 = false,
): readonly ReceivePackReport[] {
  try {
    let status = response;
    if (sideBand) {
      const packets = reportPackets(response);
      if (packets.some((packet) => packet[0] !== 1 && packet[0] !== 2))
        return [];
      const parts = packets
        .filter((packet) => packet[0] === 1)
        .map((packet) => packet.subarray(1));
      status = new Uint8Array(
        parts.reduce((size, part) => size + part.length, 0),
      );
      let offset = 0;
      for (const part of parts) {
        status.set(part, offset);
        offset += part.length;
      }
    }
    const lines = reportPackets(status).map((line) =>
      pushDecoder.decode(line).replace(/\n$/u, ""),
    );
    if (lines.shift() !== "unpack ok") return [];
    const accepted: {
      sourceRef: string;
      ref: string;
      commit: string | null;
      previous: string | null;
    }[] = [];
    let current:
      | {
          sourceRef: string;
          ref: string;
          commit: string | null;
          previous: string | null;
        }
      | undefined;
    for (const line of lines) {
      if (/^ok refs\/[^\s\0]+$/u.test(line)) {
        current = {
          sourceRef: line.slice(3),
          ref: line.slice(3),
          commit: null,
          previous: null,
        };
        accepted.push(current);
      } else if (/^ng refs\/[^\s\0]+ .+$/u.test(line)) {
        current = undefined;
      } else if (
        reportV2 &&
        current !== undefined &&
        /^option refname refs\/[^\s\0]+$/u.test(line)
      ) {
        current.ref = line.slice("option refname ".length);
      } else if (
        reportV2 &&
        current !== undefined &&
        /^option new-oid [0-9a-f]{40}$/u.test(line)
      ) {
        current.commit = line.slice("option new-oid ".length);
      } else if (
        reportV2 &&
        current !== undefined &&
        /^option old-oid [0-9a-f]{40}$/u.test(line)
      ) {
        current.previous = line.slice("option old-oid ".length);
      } else if (
        reportV2 &&
        current !== undefined &&
        line === "option forced-update"
      ) {
        // The flag describes how the update was authorized, not its object identities.
      } else return [];
    }
    return accepted;
  } catch (cause) {
    if (cause instanceof InvalidPushRequest || cause instanceof TypeError)
      return [];
    throw cause;
  }
}

/** Refs the provider accepted, read from a complete report-status. */
export function acceptedRefs(
  response: Uint8Array,
  sideBand: boolean,
): ReadonlySet<string> {
  return new Set(
    readReceivePackReport(response, sideBand).map(({ ref }) => ref),
  );
}

/** The decoded receive-pack command section; pack bytes remain unopened. */
export type ReceivePack =
  | Readonly<{
      kind: "ok";
      updates: readonly GitRefUpdate[];
      capabilities: readonly string[];
      /** Opaque retained pack bytes after the decoded command flush. */
      pack: Uint8Array;
    }>
  | Readonly<{
      /** A lone flush: the probe Git sends before a chunked (large) push to
       * check authentication; it updates nothing. */
      kind: "probe";
    }>
  | Readonly<{
      kind: "invalid";
      reason: "unparsable" | "push-cert" | "too-many";
      /** Set when the push named HEAD: what it asked, for a refusal report. */
      head?: Readonly<{
        updates: readonly GitRefUpdate[];
        capabilities: readonly string[];
      }>;
    }>;
/** Fail closed on any command the maintained Git wire contract does not support. */
export function parseReceivePack(body: Uint8Array): ReceivePack {
  if (body.byteLength === 4 && decoder.decode(body) === "0000")
    return { kind: "probe" };
  try {
    const push = pushRequest(body);
    return {
      kind: "ok",
      updates: push.commands,
      capabilities: push.capabilities,
      pack: push.pack,
    };
  } catch (cause) {
    if (!(cause instanceof InvalidPushRequest)) throw cause;
    if (cause instanceof PushedHead) {
      const { updates, capabilities } = cause;
      return {
        kind: "invalid",
        reason: cause.reason,
        head: { updates, capabilities },
      };
    }
    return { kind: "invalid", reason: cause.reason };
  }
}

/** Whole-push refusal in report-status, including the negotiated side-band framing. */
export function refusalReport(
  verdict: GitPushVerdict & { allowed: false },
  updates: readonly GitRefUpdate[],
  capabilities: readonly string[],
): Uint8Array {
  const messages = new Map(
    verdict.refused.map(({ ref, message }) => [ref, message]),
  );
  const report =
    pktLine("unpack ok\n") +
    updates
      .map(({ ref }) =>
        pktLine(
          `ng ${ref} ${(messages.get(ref) ?? "another ref in this push was refused").replace(/[\r\n\0]/gu, " ")}\n`,
        ),
      )
      .join("") +
    "0000";
  if (
    !capabilities.includes("side-band") &&
    !capabilities.includes("side-band-64k")
  )
    return encoder.encode(report);
  const bytes = encoder.encode(report);
  const chunkSize = capabilities.includes("side-band-64k") ? 65515 : 995;
  const chunks = Math.ceil(bytes.byteLength / chunkSize);
  const output = new Uint8Array(bytes.byteLength + chunks * 5 + 4);
  let offset = 0;
  for (let start = 0; start < bytes.byteLength; start += chunkSize) {
    const chunk = bytes.subarray(start, start + chunkSize);
    output.set(
      encoder.encode((chunk.byteLength + 5).toString(16).padStart(4, "0")),
      offset,
    );
    output[offset + 4] = 1;
    output.set(chunk, offset + 5);
    offset += chunk.byteLength + 5;
  }
  output.set(encoder.encode("0000"), offset);
  return output;
}

/** One upload-pack packet's data; fatal server messages retain their real reason. */
function sideBandPayload(packet: Uint8Array): Uint8Array | null {
  if (packet[0] === 3) throw new Error(decoder.decode(packet.subarray(1)));
  if (packet[0] === 1) return packet.subarray(1);
  const text = decoder.decode(packet);
  if (text.startsWith("ERR ")) throw new Error(text);
  return null;
}

/** Stream upload-pack data through the existing pkt-line decoder, buffering only an unfinished packet. */
export async function* sideBandChunks(
  body: ReadableStream<Uint8Array> | null,
): AsyncGenerator<Uint8Array> {
  if (body === null) return;
  const reader = body.getReader();
  let pending = new Uint8Array();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      const bytes = new Uint8Array(pending.byteLength + next.value.byteLength);
      bytes.set(pending);
      bytes.set(next.value, pending.byteLength);
      const section = packetSection(bytes, false);
      for (const packet of section.lines) {
        const data = sideBandPayload(packet);
        if (data !== null) yield data;
      }
      pending = new Uint8Array(section.rest);
      if (pending.byteLength >= 65520)
        throw new Error("Invalid Git side-band packet");
    }
    if (pending.byteLength !== 0)
      throw new Error("Truncated Git side-band packet");
  } finally {
    reader.releaseLock();
  }
}

/** Data channel of an upload-pack side-band reply; fatal server messages refuse. */
export function sideBandData(body: Uint8Array): Uint8Array {
  const chunks = readPacketLines(body, false).flatMap((packet) => {
    const data = sideBandPayload(packet);
    return data === null ? [] : [data];
  });
  const result = new Uint8Array(
    chunks.reduce((size, chunk) => size + chunk.length, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/** Ref names and object IDs from the maintained smart-HTTP advertisement framing. */
export function advertisedRefs(body: Uint8Array): ReadonlyMap<string, string> {
  const refs = new Map<string, string>();
  for (const raw of readPacketLines(body, false)) {
    const line = decoder.decode(raw).replace(/\n$/u, "");
    if (line.startsWith("#")) continue;
    const [entry = ""] = line.split("\0");
    const [oid = "", name = ""] = entry.split(" ");
    if (/^[0-9a-f]{40}$/u.test(oid) && name.startsWith("refs/"))
      refs.set(name, oid);
  }
  return refs;
}

/** Capabilities from the ref advertisement's first NUL-delimited capability list. */
export function advertisedCapabilities(body: Uint8Array): ReadonlySet<string> {
  for (const raw of readPacketLines(body, false)) {
    const line = decoder.decode(raw);
    const separator = line.indexOf("\0");
    if (separator >= 0)
      return new Set(
        line
          .slice(separator + 1)
          .trim()
          .split(" ")
          .filter(Boolean),
      );
  }
  return new Set();
}

/** Require self-contained pushes in receive-pack's first advertised capability list. */
export function advertiseNoThin(body: Uint8Array): Uint8Array {
  const first = packetSection(body, true, true, 16_384);
  const preamble =
    first.lines.length === 1 &&
    decoder.decode(first.lines[0]).startsWith("# service=git-receive-pack");
  const section = preamble
    ? packetSection(first.rest, true, true, 16_384)
    : first;
  const prefix = preamble
    ? body.subarray(0, body.byteLength - first.rest.byteLength)
    : new Uint8Array();
  const lines = section.lines.map((line) => decoder.decode(line));
  const index = lines.findIndex((line) => line.includes("\0"));
  if (index < 0)
    throw new Error("Git receive-pack advertisement has no capabilities");
  const line = lines[index];
  const nul = line.indexOf("\0");
  const caps = line
    .slice(nul + 1)
    .trimEnd()
    .split(" ")
    .filter(Boolean);
  if (!caps.includes("no-thin")) caps.push("no-thin");
  lines[index] =
    `${line.slice(0, nul + 1)}${caps.join(" ")}${line.endsWith("\n") ? "\n" : ""}`;
  if (section.rest.byteLength !== 0)
    throw new Error("Unexpected Git receive-pack advertisement data");
  const refs = encoder.encode(lines.map(pktLine).join("") + "0000");
  const result = new Uint8Array(prefix.byteLength + refs.byteLength);
  result.set(prefix);
  result.set(refs, prefix.byteLength);
  return result;
}

/** One protocol refusal response for native bindings and both hosts' HTTP doors. */
export function receivePackRefusal(
  message: string,
  updates: readonly GitRefUpdate[],
  capabilities: readonly string[],
): GitExchangeResponse {
  return {
    status: 200,
    headers: {
      "content-type": "application/x-git-receive-pack-result",
      "cache-control": "no-cache",
    },
    body: refusalReport(
      { allowed: false, refused: updates.map(({ ref }) => ({ ref, message })) },
      updates,
      capabilities,
    ),
  };
}
