import { RpcStub, RpcTarget } from "@fungi.computer/capnweb";
import { expect, it } from "vitest";
import { issueIndexRead } from "./issues.js";

it("decodes snapshots and independent index status through the native App capability", async () => {
  class Host extends RpcTarget {
    list() {
      return [];
    }
    status() {
      return {
        snapshot: null,
        validation: {
          repository: "tracker",
          commit: "a".repeat(40),
          state: "queued",
          attempts: 1,
          failure: "publisher-unavailable",
          diagnostics: [],
        },
      };
    }
  }
  using remote = new RpcStub(new Host());
  const handle = issueIndexRead.schema.parse(remote);
  expect(await handle.list()).toEqual([]);
  expect(await handle.status()).toMatchObject({
    snapshot: null,
    validation: { failure: "publisher-unavailable" },
  });
});

it("never passes repository bytes, or any field it does not know, to an App", async () => {
  class Host extends RpcTarget {
    list() {
      return [];
    }
    status() {
      return {
        snapshot: null,
        validation: null,
        files: { "issue.md": "private issue text" },
      };
    }
  }
  using remote = new RpcStub(new Host());
  const handle = issueIndexRead.schema.parse(remote);
  expect(await handle.status()).toEqual({ snapshot: null, validation: null });
});

it("shows an issue it cannot place as needing triage, and never as ready", async () => {
  const commit = "a".repeat(40);
  const record = (id: string, status: string, priority: string) => ({
    id,
    title: id,
    status,
    priority,
    assignee: null,
    areas: [],
    blocked_by: [],
    path: `${id}.md`,
    blocked: false,
  });
  const summary = (id: string, status: string) => ({
    id,
    path: `${id}.md`,
    status,
    blocked: false,
  });
  const broken = { path: "d.md", code: "too-poetic", detail: "Say it plainly" };
  class Host extends RpcTarget {
    list() {
      return [];
    }
    status() {
      return {
        snapshot: {
          repository: "tracker",
          commit,
          indexedAt: 1,
          report: {
            schemaVersion: 1,
            status: "mostly",
            issues: [
              summary("a", "ready-for-robot"),
              summary("b", "ready-for-agent"),
              summary("c", "ready-for-agent"),
            ],
            records: [
              record("a", "ready-for-robot", "p1"),
              record("b", "ready-for-agent", "p9"),
              record("c", "ready-for-agent", "p2"),
            ],
            frontier: ["a", "b", "c"],
            diagnostics: [broken],
          },
        },
        validation: {
          repository: "tracker",
          commit,
          state: "resting",
          attempts: 1,
          failure: "raining",
          diagnostics: [broken],
        },
      };
    }
  }
  using remote = new RpcStub(new Host());
  const { snapshot, validation } = await issueIndexRead.schema
    .parse(remote)
    .status();
  const diagnostics = [{ ...broken, code: "could-not-be-read" }];
  expect(snapshot?.report).toEqual({
    schemaVersion: 1,
    status: "fail",
    issues: [
      summary("a", "needs-triage"),
      summary("b", "needs-triage"),
      summary("c", "ready-for-agent"),
    ],
    records: [
      record("a", "needs-triage", "p1"),
      record("b", "needs-triage", "p3"),
      record("c", "ready-for-agent", "p2"),
    ],
    frontier: ["c"],
    diagnostics,
  });
  expect(validation).toMatchObject({
    state: "queued",
    failure: null,
    diagnostics,
  });
});

it("refuses a status without a field it needs", async () => {
  class Host extends RpcTarget {
    list() {
      return [];
    }
    status() {
      return { snapshot: null };
    }
  }
  using remote = new RpcStub(new Host());
  const handle = issueIndexRead.schema.parse(remote);
  await expect(handle.status()).rejects.toMatchObject({ code: "PROTOCOL" });
});

it("rejects a mutable branch name where the metadata contract requires a commit", async () => {
  class Host extends RpcTarget {
    list() {
      return [];
    }
    status() {
      return {
        snapshot: null,
        validation: {
          repository: "tracker",
          commit: "main",
          state: "queued",
          attempts: 0,
          failure: null,
          diagnostics: [],
        },
      };
    }
  }
  using remote = new RpcStub(new Host());
  const handle = issueIndexRead.schema.parse(remote);
  await expect(handle.status()).rejects.toMatchObject({ code: "PROTOCOL" });
});
