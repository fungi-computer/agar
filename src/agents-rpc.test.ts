import { newMessagePortRpcSession, RpcTarget } from "@fungi.computer/capnweb";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect, it, vi, onTestFinished } from "vitest";
import * as z from "zod";

import {
  agentList,
  agentInstructions,
  agentManage,
  agentSessionRead,
  archiveAppAgent,
  createAppAgent,
  listArchivedAppAgents,
  openAppAgent,
  openAppInbox,
  restoreAppAgent,
} from "./agents.js";
import {
  AgentPageTransport,
  createAgentPageHandle,
} from "./agent-page-host.js";
import { AppError, describeAppError } from "./errors.js";
import { AppFailureCodec } from "./failure.js";
import { retryTransientRead } from "./internal/transient-retry.js";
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

it("lets a chat file past the Agent's message limit, up to its own", async () => {
  const send = vi.fn(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  const transport = new AgentPageTransport(false, send);
  const post = async (path: string, bytes: number) =>
    (
      await transport.fetch(
        new Request(`https://agent-session.fungi.invalid${path}`, {
          method: "POST",
          body: new Uint8Array(bytes),
        }),
      )
    ).status;
  const threeMiB = 3 * 1024 * 1024;
  expect(await post("/sessions/main/uploads", threeMiB)).toBe(204);
  expect(await post("/sessions/main/command", threeMiB)).toBe(413);
  expect(await post("/sessions/main/uploads", 33 * 1024 * 1024)).toBe(413);
  expect(send).toHaveBeenCalledOnce();
});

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

/** One granted handle, held by an App across RPC. */
function acrossRpc(host: RpcTarget) {
  const channel = new MessageChannel();
  const served = newMessagePortRpcSession(channel.port1, host);
  const remote = newMessagePortRpcSession(channel.port2);
  const capabilities = createCapabilityRegistry();
  capabilities.provide(agentManage, agentManage.schema.parse(remote));
  capabilities.provide(agentList, agentList.schema.parse(remote));
  return {
    capabilities,
    [Symbol.dispose]: () => {
      remote[Symbol.dispose]();
      served[Symbol.dispose]();
    },
  };
}

const archiveHost = (answer: () => Response) => {
  const request = vi.fn(() => Promise.resolve(answer()));
  const handle = createAgentPageHandle(agentManage.id, {
    directoryEnvelope: true,
    request,
    open: () => {
      throw new Error("Unexpected open");
    },
  });
  return { request, handle };
};
const agentId = "agent_one";

it.each([
  [200, { archived: true, revision: 1 }, { settled: true }],
  // The Agent kept the change; only its lists or schedules are behind.
  [
    503,
    { error: "unreadable", message: "Later", archived: true, revision: 1 },
    { settled: false },
  ],
  [409, { error: "running", message: "Command c" }, { refused: "working" }],
  [409, { error: "pending", message: "Command c" }, { refused: "waiting" }],
  [403, { error: "not_creator" }, { refused: "not_allowed" }],
  [403, { error: "not_granted" }, { refused: "not_allowed" }],
  [404, { error: "not_found" }, { refused: "gone" }],
  [403, { error: "self", message: "Own control" }, { refused: "self" }],
  [503, { error: "unreadable", message: "Later" }, { refused: "unreadable" }],
  [409, { error: "archived", message: "Already" }, { refused: "archived" }],
  [401, { error: "Sign in to use this Oyster" }, { refused: "signed_out" }],
  [403, { error: "Only a member archives Agents" }, { refused: "not_allowed" }],
  [403, { error: "Forbidden" }, { refused: "not_allowed" }],
  [403, { error: "Owner only" }, { refused: "not_allowed" }],
  [403, { error: "App Agent archive denied" }, { refused: "app_not_approved" }],
  [403, { error: "Agent access denied" }, { refused: "app_not_approved" }],
  [
    403,
    { error: "Capability permission denied" },
    { refused: "app_not_approved" },
  ],
  [403, { error: "Team suspended" }, { refused: "team_suspended" }],
  [404, { error: "No such agent" }, { refused: "gone" }],
] as const)(
  "archiving answers a host's %i with what happened",
  async (status, body, expected) => {
    const { request, handle } = archiveHost(() =>
      Response.json(body, { status }),
    );
    using app = acrossRpc(handle);
    expect(await archiveAppAgent(app.capabilities, { agentId })).toEqual(
      expected,
    );
    expect(request).toHaveBeenCalledExactlyOnceWith("archive", { agentId });
  },
);

it.each([
  [403, { error: "Owner direct only" }],
  [404, { error: "Not found" }],
])(
  "guesses no cause for a %i that states none it knows",
  async (status, body) => {
    const { handle } = archiveHost(() => Response.json(body, { status }));
    using app = acrossRpc(handle);
    await expect(
      archiveAppAgent(app.capabilities, { agentId }),
    ).rejects.toBeInstanceOf(AppError);
  },
);

it("never calls a restore done while the Agent is still archived", async () => {
  const { handle } = archiveHost(() =>
    Response.json(
      { error: "unreadable", message: "Later", archived: true, revision: 1 },
      { status: 503 },
    ),
  );
  using app = acrossRpc(handle);
  await expect(
    restoreAppAgent(app.capabilities, { agentId }),
  ).rejects.toBeInstanceOf(AppError);
});

it("a host released before archiving says it cannot, for all three calls", async () => {
  class Older extends RpcTarget {
    list() {
      return [];
    }
    create() {
      return null;
    }
    computers() {
      return null;
    }
    attachComputer() {
      return null;
    }
    open() {
      return null;
    }
  }
  using app = acrossRpc(new Older());
  for (const call of [
    () => archiveAppAgent(app.capabilities, { agentId }),
    () => restoreAppAgent(app.capabilities, { agentId }),
    () => listArchivedAppAgents(app.capabilities),
  ])
    await expect(call()).rejects.toMatchObject({ code: "CAPABILITY_DENIED" });
});

it.each([
  ["connection_lost", "connection to the Agent was lost"],
  ["unknown", "internal error"],
  ["timeout", "took too long"],
  ["suspended", "Team is suspended"],
  ["not_found", "Not found"],
] as const)(
  "keeps %s through the Instructions handle without multiplying the host retry",
  async (reason, copy) => {
    const channel = new MessageChannel();
    const host = newMessagePortRpcSession(
      channel.port1,
      createAgentPageHandle(agentInstructions.id, {
        directoryEnvelope: false,
        request: () =>
          Promise.resolve(
            AppFailureCodec.toResponse({ reason, retryable: false }),
          ),
        open: () => {
          throw new Error("Unexpected open");
        },
      }),
    );
    onTestFinished(() => {
      host[Symbol.dispose]();
    });
    using remote = newMessagePortRpcSession(channel.port2);
    const handle = agentInstructions.schema.parse(remote);
    const failure: unknown = await handle
      .read({ agentId: "agent_one" })
      .catch((cause: unknown) => cause);
    if (!(failure instanceof AppError))
      throw new Error("Expected an App failure");
    expect(describeAppError(failure).message).toContain(copy);
    expect(retryTransientRead(0, failure)).toBe(false);
  },
);
