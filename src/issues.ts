import * as Schema from "effect/Schema";
import * as z from "zod";
import {
  issueIndexSnapshotSchema,
  issueIndexStateSchema,
  type IssueIndexSnapshot,
  type IssueIndexState,
} from "@fungi.computer/issues/report";
import {
  defineCapability,
  type CapabilityContract,
  type CapabilityDirectory,
} from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
} from "./internal/rpc-contract.js";

/** Read-only metadata for the selected Team; the host checks membership on every call. */
export type AppIssueIndexHandle = Readonly<{
  /** List successful metadata snapshots for the selected Team. */
  list(): Promise<readonly IssueIndexSnapshot[]>;
  /** Read current validation state and the last successful snapshot. */
  status(): Promise<IssueIndexState>;
}>;
const data = <A>(schema: Schema.Codec<A, unknown>) =>
  rpcDataSchema(
    z
      .unknown()
      .transform((value) =>
        Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(value),
      ),
  );
/** Native RPC capability for member-admitted Team issue metadata reads. */
export const issueIndexRead: CapabilityContract<AppIssueIndexHandle> =
  defineCapability(
    "team.issue-index.read",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        list: rpcMethod(data(Schema.Array(issueIndexSnapshotSchema))),
        status: rpcMethod(data(issueIndexStateSchema)),
      }),
    ),
  );

/** Retained list contract for Apps reading successful snapshots. */
export function listAppIssueIndexes(
  capabilities: CapabilityDirectory,
): Promise<readonly IssueIndexSnapshot[]> {
  return capabilities.require(issueIndexRead).list();
}
