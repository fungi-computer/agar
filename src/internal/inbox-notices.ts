import { pushWaitingNoticeSchema } from "@fungi.computer/puffball/push-waiting-notice";
import { buildOnMergeNoticeSchema } from "@fungi.computer/puffball/build-on-merge-notice";
import { sellerClosureNoticeSchema } from "@fungi.computer/puffball/seller-closure-notice";
import { workflowChainNoticeSchema } from "@fungi.computer/puffball/workflow-chain-notice";
import { artifactDispositionNoticeSchema } from "@fungi.computer/puffball/artifact-dispositions";
import * as Schema from "effect/Schema";
import type { AppAgentTransport } from "../agents.js";

const time = Schema.Number.pipe(
  Schema.check(Schema.isInt()),
  Schema.check(Schema.isGreaterThanOrEqualTo(0)),
);
const knownKinds = new Set<string>([
  sellerClosureNoticeSchema.fields.kind.literal,
  pushWaitingNoticeSchema.fields.kind.literal,
  buildOnMergeNoticeSchema.fields.kind.literal,
  workflowChainNoticeSchema.fields.kind.literal,
]);
const teamNoticeSchema = Schema.Union([
  Schema.Struct({
    ...artifactDispositionNoticeSchema.fields,
    // Unknown fields are dropped, but not this one: a notice of another
    // kind has every field needed here and must not be read as this one.
    kind: Schema.optionalKey(Schema.Never),
    reason: Schema.optional(artifactDispositionNoticeSchema.fields.reason),
    createdAt: time,
  }),
  Schema.Struct({ ...sellerClosureNoticeSchema.fields, createdAt: time }),
  Schema.Struct({ ...pushWaitingNoticeSchema.fields, createdAt: time }),
  Schema.Struct({ ...buildOnMergeNoticeSchema.fields, createdAt: time }),
  Schema.Struct({ ...workflowChainNoticeSchema.fields, createdAt: time }),
]);
const isTeamNotice = Schema.is(Schema.toType(teamNoticeSchema));
const decodeTeamNotices = Schema.decodeUnknownSync(
  Schema.Struct({
    items: Schema.Array(
      Schema.Union([
        teamNoticeSchema,
        // A kind of a later release. Nothing in it is shown.
        Schema.Struct({
          kind: Schema.String.check(
            Schema.makeFilter((kind) => !knownKinds.has(kind)),
          ),
        }),
      ]),
    ).pipe(Schema.check(Schema.isMaxLength(100))),
    next: Schema.NullOr(
      Schema.String.pipe(Schema.check(Schema.isMaxLength(1024))),
    ),
  }),
);

/**
 * Shared Team notices use the same member-admitted inbox transport as Session
 * reads. `unread` counts notices of a kind this App does not know, so it can say
 * that there are some instead of hiding them.
 */
export async function readTeamInboxNoticePage(
  transport: Pick<AppAgentTransport, "baseUrl" | "fetch">,
  after: string | null = null,
) {
  const url = new URL(`${transport.baseUrl}/inbox/notices`);
  if (after !== null) url.searchParams.set("after", after);
  const response = await transport.fetch(url);
  if (!response.ok) throw new Error("Team notices unavailable");
  const { items, next } = decodeTeamNotices(await response.json());
  const known = items.filter((item) => isTeamNotice(item));
  return { items: known, unread: items.length - known.length, next };
}
