import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect, it, vi } from "vitest";
import * as z from "zod";

import {
  agentManage,
  agentSessionRead,
  createAppAgent,
  openAppAgent,
  openAppInbox,
} from "./agents.js";
import {
  AgentPageTransport,
  createAgentPageHandle,
} from "./agent-page-host.js";
import { AppError } from "./errors.js";
import { createCapabilityRegistry } from "./capabilities.js";

it.each([
  { kind: "agent", cancellation: "request" },
  { kind: "agent", cancellation: "connection" },
  { kind: "agent", cancellation: "reader" },
  { kind: "agent", cancellation: "session" },
  { kind: "inbox", cancellation: "request" },
  { kind: "inbox", cancellation: "connection" },
  { kind: "inbox", cancellation: "reader" },
  { kind: "inbox", cancellation: "session" },
] as const)(
  "releases the $kind HTTP stream on $cancellation cancellation across RPC",
  async ({ kind, cancellation }) => {
    const disconnected = vi.fn();
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(": connected\n\n");
      response.once("close", disconnected);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = z
      .object({ port: z.number().int().min(1).max(65_535) })
      .parse(server.address());
    const origin = `http://127.0.0.1:${String(port)}`;

    const connect = () =>
      new AgentPageTransport(true, (url, init) =>
        fetch(origin + url.pathname, init),
      );
    class Directory extends RpcTarget {
      open() {
        return connect();
      }
      openInbox() {
        return connect();
      }
    }
    const channel = new MessageChannel();
    const host = newMessagePortRpcSession(channel.port1, new Directory());
    const remote = newMessagePortRpcSession<Directory>(channel.port2);
    const capabilities = createCapabilityRegistry();
    capabilities.provide(
      agentSessionRead,
      agentSessionRead.schema.parse(remote),
    );
    const transport =
      kind === "agent"
        ? await openAppAgent(capabilities, { agentId: "agent_test" })
        : await openAppInbox(capabilities);
    let remoteClosed = false;
    try {
      const abort = new AbortController();
      const path = kind === "agent" ? "/sessions/main/events" : "/inbox/events";
      const response = await transport.fetch(`${transport.baseUrl}${path}`, {
        signal: abort.signal,
      });
      const reader = response.body?.getReader();
      expect(reader).toBeDefined();
      expect((await reader?.read())?.done).toBe(false);
      if (cancellation === "request") abort.abort();
      else if (cancellation === "connection") await transport.close();
      else if (cancellation === "reader") await reader?.cancel();
      else {
        remote[Symbol.dispose]();
        remoteClosed = true;
      }
      await vi.waitFor(() => {
        expect(disconnected).toHaveBeenCalledExactlyOnceWith();
      });
    } finally {
      if (!remoteClosed) {
        await transport.close();
        remote[Symbol.dispose]();
      }
      host[Symbol.dispose]();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }
  },
);

it("closing one Agent connection never closes its sibling or reopens it", async () => {
  const send = vi.fn(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  const mount = new AbortController();
  const first = new AgentPageTransport(true, send, mount.signal);
  const second = new AgentPageTransport(true, send, mount.signal);
  const request = new Request("https://agent-session.fungi.invalid/sessions");
  await first.close();
  await expect(first.fetch(request)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect((await second.fetch(request)).status).toBe(204);
  mount.abort();
  await expect(second.fetch(request)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(send).toHaveBeenCalledOnce();
});

it("a Team without credit is told so by type across RPC, so an App can offer Billing", async () => {
  const channel = new MessageChannel();
  const host = newMessagePortRpcSession(
    channel.port1,
    createAgentPageHandle(agentManage.id, {
      directoryEnvelope: true,
      request: () =>
        Promise.resolve(
          Response.json(
            {
              error: "funding_required",
              resource: "agents",
              message: "Add credit to this Team in Billing.",
            },
            { status: 403 },
          ),
        ),
      open: () => {
        throw new Error("Unexpected open");
      },
    }),
  );
  const remote = newMessagePortRpcSession(channel.port2);
  const capabilities = createCapabilityRegistry();
  capabilities.provide(agentManage, agentManage.schema.parse(remote));
  try {
    const refused: unknown = await createAppAgent(capabilities, {
      name: "Pip",
      requestId: "create",
    }).catch((cause: unknown) => cause);
    expect(refused).toBeInstanceOf(AppError);
    expect(refused).toMatchObject({ code: "INSUFFICIENT_CREDIT" });
  } finally {
    remote[Symbol.dispose]();
    host[Symbol.dispose]();
  }
});
