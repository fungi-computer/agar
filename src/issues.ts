import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as Struct from "effect/Struct";
import * as z from "zod";
import {
  issueDiagnosticSchema,
  issueIndexRecordSchema,
  issueIndexSnapshotSchema,
  issueIndexStateSchema,
  issueStatusSchema,
  issueSummarySchema,
  issueTrackerReportSchema,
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
  list(): Promise<readonly AppIssueIndexSnapshot[]>;
  /** Read current validation state and the last successful snapshot. */
  status(): Promise<AppIssueIndexState>;
}>;
// What the host answers. It may be of a later release: a field this App does not
// know is dropped, and a value it does not know in a fixed list is read as
// below. An issue it cannot place needs triage and is never ready.
const isStatus = Schema.is(issueStatusSchema);
const isPriority = Schema.is(issueIndexRecordSchema.fields.priority);
const isCode = Schema.is(issueDiagnosticSchema.fields.code);
const laterDiagnosticSchema = issueDiagnosticSchema.mapFields(
  Struct.assign({
    // The rule is not named, for another one would be a wrong cause. The path
    // and the explanation are kept, and those are what a person reads.
    code: Schema.String.pipe(
      Schema.decodeTo(
        Schema.Union([
          issueDiagnosticSchema.fields.code,
          Schema.Literal("could-not-be-read"),
        ]),
        {
          decode: SchemaGetter.transform((code) =>
            isCode(code) ? code : ("could-not-be-read" as const),
          ),
          encode: SchemaGetter.transform((code: string) => code),
        },
      ),
    ),
  }),
);
const readDiagnostics = Struct.assign({
  diagnostics: Schema.Array(Schema.toType(laterDiagnosticSchema)),
});
const readReportSchema = Schema.toType(
  issueTrackerReportSchema.mapFields(readDiagnostics),
);
const laterReportSchema = issueTrackerReportSchema
  .mapFields(
    Struct.assign({
      status: Schema.String,
      issues: Schema.Array(
        issueSummarySchema.mapFields(Struct.assign({ status: Schema.String })),
      ),
      records: Schema.Array(
        issueIndexRecordSchema.mapFields(
          Struct.assign({ status: Schema.String, priority: Schema.String }),
        ),
      ),
      diagnostics: Schema.Array(laterDiagnosticSchema),
    }),
  )
  .pipe(
    Schema.decodeTo(readReportSchema, {
      decode: SchemaGetter.transform((report) => {
        const unclear = new Set(
          [
            ...report.issues.filter(({ status }) => !isStatus(status)),
            ...report.records.filter(
              ({ status, priority }) =>
                !isStatus(status) || !isPriority(priority),
            ),
          ].map(({ id }) => id),
        );
        const statusOf = (issue: { id: string; status: string }) =>
          isStatus(issue.status) && !unclear.has(issue.id)
            ? issue.status
            : ("needs-triage" as const);
        return {
          ...report,
          status:
            report.status === "pass" ? ("pass" as const) : ("fail" as const),
          issues: report.issues.map((issue) => ({
            ...issue,
            status: statusOf(issue),
          })),
          records: report.records.map((record) => ({
            ...record,
            status: statusOf(record),
            priority: isPriority(record.priority)
              ? record.priority
              : ("p3" as const),
          })),
          frontier: report.frontier.filter((id) => !unclear.has(id)),
        };
      }),
      encode: SchemaGetter.transform((report) => report),
    }),
  );
const laterSnapshotSchema = issueIndexSnapshotSchema.mapFields(
  Struct.assign({ report: laterReportSchema }),
);
const validationSchema = issueIndexStateSchema.fields.validation.members[0];
const isJobState = Schema.is(validationSchema.fields.state);
const isJobFailure = Schema.is(validationSchema.fields.failure);
const readValidationSchema = Schema.toType(
  validationSchema.mapFields(readDiagnostics),
);
const laterStateSchema = issueIndexStateSchema.mapFields(
  Struct.assign({
    snapshot: Schema.NullOr(laterSnapshotSchema),
    validation: Schema.NullOr(
      validationSchema
        .mapFields(
          Struct.assign({
            state: Schema.String,
            failure: Schema.NullOr(Schema.String),
            diagnostics: Schema.Array(laterDiagnosticSchema),
          }),
        )
        .pipe(
          Schema.decodeTo(readValidationSchema, {
            // Not finished as far as this App can tell; the next read says more.
            decode: SchemaGetter.transform(({ state, failure, ...rest }) => ({
              ...rest,
              state: isJobState(state) ? state : ("queued" as const),
              failure: isJobFailure(failure) ? failure : null,
            })),
            encode: SchemaGetter.transform((validation) => validation),
          }),
        ),
    ),
  }),
);
/** A successful snapshot as an App reads it. */
export type AppIssueIndexSnapshot = typeof laterSnapshotSchema.Type;
/** Validation state and the last successful snapshot, as an App reads them. */
export type AppIssueIndexState = typeof laterStateSchema.Type;
const data = <A>(schema: Schema.Codec<A, unknown>) =>
  rpcDataSchema(
    z.unknown().transform((value) => Schema.decodeUnknownSync(schema)(value)),
  );
/** Native RPC capability for member-admitted Team issue metadata reads. */
export const issueIndexRead: CapabilityContract<AppIssueIndexHandle> =
  defineCapability(
    "team.issue-index.read",
    1,
    z.lazy(() =>
      rpcHandleSchema({
        list: rpcMethod(data(Schema.Array(laterSnapshotSchema))),
        status: rpcMethod(data(laterStateSchema)),
      }),
    ),
  );

/** Retained list contract for Apps reading successful snapshots. */
export function listAppIssueIndexes(
  capabilities: CapabilityDirectory,
): Promise<readonly AppIssueIndexSnapshot[]> {
  return capabilities.require(issueIndexRead).list();
}
