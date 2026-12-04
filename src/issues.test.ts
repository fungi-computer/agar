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

it("rejects repository bytes leaking into an App metadata result", async () => {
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
