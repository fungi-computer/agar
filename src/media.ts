import * as z from "zod";
import { defineCapability } from "./capabilities.js";
import {
  rpcDataSchema,
  rpcHandleSchema,
  rpcMethod,
  rpcVoid,
} from "./internal/rpc-contract.js";
import * as Schema from "effect/Schema";
import { mediaProviderDiagnosticSchema } from "./internal/media-diagnostic.js";
import type { MediaProviderDiagnostic } from "./errors.js";

export {
  mediaLibraryMethod,
  mediaLibraryInputSchema,
  mediaLibraryPathSchema,
  mediaLibraryResponseSchema,
} from "./media-library.js";
import type {
  CapabilityContract,
  CapabilityDirectory,
} from "./capabilities.js";
import { AppError } from "./errors.js";
import {
  appFailureReasonSchema,
  referenceSchema as failureReferenceSchema,
} from "./internal/failure-core.js";
import { ownedRpcValue } from "./internal/rpc-disposal.js";

/**
 * The Media owner decides Team, Installation, Release, Grant and Computer
 * authority before issuing this handle. The App contributes only generation
 * settings and selected destination/references. The IDs in those selections
 * are not authority: the host revalidates every one against its current
 * admitted Computer scope when it accepts a generation.
 *
 * The owner intentionally returns completed metadata. Operation state,
 * provider identifiers and billing records remain owner facts. The exposed
 * request reference identifies a replay; it grants no authority.
 */
export type MediaGenerationInput = Readonly<{
  destination: Readonly<{ path: string }>;
  settings: MediaGenerationSelection;
}>;

/** The encodings a completed generation can be saved as. */
export type MediaOutputFormat = "png" | "jpeg" | "gif" | "webp" | "mp4" | "mp3";

/** Metadata for one completed generation: the saved destination, pixel
 * dimensions (none for audio), format, model used, and its cost. */
export type MediaGenerationResult = Readonly<{
  bytes: number;
  costMilliunits: number;
  destination: Readonly<{ computerId: string; path: string }>;
  format: MediaOutputFormat;
  /** Requested size; absent for audio. */
  height?: number;
  model: string;
  /** Requested size; absent for audio. */
  width?: number;
}>;

/** A host's price for one exact request. */
export type MediaGenerationQuote = Readonly<{
  /** Milliunits of a cent the Team would be charged. */
  costMilliunits: number;
}>;

/** The host's typed reason a generation failed: code, message, retry truth
 * and, when known, the stage that failed. */
export type MediaGenerationFailure = z.output<
  typeof mediaGenerationFailureSchema
>;

/** A decoded Media failure; null stage means the host could not identify it. */
export class MediaGenerationError extends AppError {
  readonly stage: NonNullable<MediaGenerationFailure["stage"]> | null;
  /** Bounded provider facts only; never the original provider cause. */
  readonly provider: MediaProviderDiagnostic | undefined;

  constructor(failure: MediaGenerationFailure) {
    super(failure.message, {
      code: failure.code,
      retryable: failure.retryable,
      ...(failure.need !== undefined && { need: failure.need }),
      ...(failure.reason !== undefined && { reason: failure.reason }),
      ...(failure.ref !== undefined && { ref: failure.ref }),
    });
    this.stage = failure.stage ?? null;
    this.provider = failure.provider;
  }
}

/** Transport-safe result from the host-owned generation attempt. */
export type MediaGenerationOutcome =
  | Readonly<{ kind: "succeeded"; result: MediaGenerationResult }>
  | Readonly<{ kind: "failed"; failure: MediaGenerationFailure }>;

/** A supplier finished this request; the host is fetching its existing video. */
export const mediaDeliveryPendingSchema = /* @__PURE__ */ (() =>
  z.strictObject({
    /** This original video is made and is being fetched, not generated again. */
    kind: z.literal("bringing-home"),
    /** The next read's pause; fetching is owned by the host, never this poll. */
    retryAfterMs: z.number().int().min(1000).max(60_000),
  }))();

/** Live object-capability shape supplied by the host. */
export type MediaGenerationHandle = {
  /** Fetch the Computer scope, available models, and whether generation
   * is currently allowed. */
  describe(): Promise<
    Partial<Disposable> & {
      readonly computerId: string;
      readonly canGenerate: boolean;
      readonly models: readonly MediaModel[];
    }
  >;
  /** Price one exact request without starting it; hosts that cannot omit it. */
  quote?(
    settings: MediaGenerationSelection,
  ): Promise<Partial<Disposable> & MediaGenerationQuote>;
  /** Begin a new generation attempt on the host and return its handle. */
  createAttempt(): Promise<MediaGenerationAttemptHandle>;
  /** Resume a previously started attempt identified by its reference. */
  restoreAttempt(
    reference: MediaGenerationReference,
  ): Promise<MediaGenerationAttemptHandle>;
  /** Tell the host to stop an in-flight or pending attempt. */
  cancelAttempt(reference: MediaGenerationReference): Promise<void>;
};

/** Host-supplied object-capability for one attempt, before Agar wraps it
 * into the typed MediaGenerationAttempt. */
export type MediaGenerationAttemptHandle = Partial<Disposable> & {
  /** Fetch this attempt's replay reference from the host. */
  reference(): Promise<MediaGenerationReference & Partial<Disposable>>;
  /** Ask the host to run generation for this attempt with the given
   * input. A host that works on after the page closes calls `onStarted` once
   * it has taken the request; an older one never does. */
  generate(
    input: MediaGenerationInput,
    onStarted?: () => void,
    onDelivery?: () => void,
  ): Promise<MediaGenerationOutcome & Partial<Disposable>>;
};

/** One generation attempt: a stable reference plus the ability to run
 * (or retry) generation against it until disposed. */
export type MediaGenerationAttempt = Disposable & {
  readonly reference: MediaGenerationReference;
  /** Run generation for this attempt and return the saved result, or
   * throw MediaGenerationError on failure. An abort signal only ends the
   * waiting: work the host started goes on, and restoreAttempt finds its
   * result. To end the work itself, call the session's cancelAttempt.
   * `onStarted` runs once the host has taken work that goes on by itself. */
  generate(
    input: MediaGenerationInput,
    options?: {
      readonly signal?: AbortSignal;
      readonly onStarted?: () => void;
      /** Called when the supplier finished and this same request is being fetched. */
      readonly onDelivery?: () => void;
    },
  ): Promise<MediaGenerationResult>;
};

/** The validated, App-facing handle returned by openMediaGeneration: the
 * Computer's model catalog plus the ability to start or resume
 * attempts. */
export type MediaGenerationSession = Readonly<{
  computerId: string;
  canGenerate: boolean;
  models: readonly MediaModel[];
  /**
   * What the host would charge for these exact settings, in milliunits of a
   * cent, after its billing policy: the number metering will hold at
   * admission. Null when the host cannot price; nothing is started or held.
   */
  quote: (
    settings: MediaGenerationSelection,
  ) => Promise<MediaGenerationQuote | null>;
  /** Start a fresh generation attempt scoped to this session's
   * Computer. */
  createAttempt(): Promise<MediaGenerationAttempt>;
  /** Resume an attempt from a reference returned earlier in this
   * session. */
  restoreAttempt(
    reference: MediaGenerationReference,
  ): Promise<MediaGenerationAttempt>;
  /** Stop an attempt because the person asked to; never because a window
   * closed. Work already sent to a provider is still paid for, and its result
   * stays under the same reference. */
  cancelAttempt(reference: MediaGenerationReference): Promise<void>;
}>;

/** One narrow Media capability: discover the retained catalog and generate. */

const text = (maximum: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.check(Schema.isMaxLength(maximum)),
  );
/** A replay identity, never an authorization capability. */
export const mediaGenerationReferenceSchema = /* @__PURE__ */ Schema.Struct({
  requestId: /* @__PURE__ */ text(256),
  computerId: /* @__PURE__ */ text(256),
});
/** An opaque replay identity for one attempt; it identifies a request,
 * not an authorization to use it. */
export type MediaGenerationReference = Schema.Schema.Type<
  typeof mediaGenerationReferenceSchema
>;

const safeInteger = /* @__PURE__ */ Schema.Number.pipe(
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isInt()),
  /* @__PURE__ */ Schema.check(
    /* @__PURE__ */ Schema.makeFilter(Number.isSafeInteger, {
      message: "Expected a safe integer",
    }),
  ),
);
const positiveInteger = /* @__PURE__ */ safeInteger.pipe(
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isGreaterThan(0)),
);
const nonNegativeInteger = /* @__PURE__ */ safeInteger.pipe(
  /* @__PURE__ */ Schema.check(
    /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
  ),
);
const nonNegativeNumber = /* @__PURE__ */ Schema.Number.pipe(
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isFinite()),
  /* @__PURE__ */ Schema.check(
    /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0),
  ),
);
const positiveNumber = /* @__PURE__ */ Schema.Number.pipe(
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isFinite()),
  /* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isGreaterThan(0)),
);

/** Video frame/reference role, interpreted by the host's model catalog. */
export const mediaVideoReferenceRoleSchema = /* @__PURE__ */ Schema.Literals([
  "first-frame",
  "last-frame",
  "reference",
]);
/** One provider-independent frame/reference role. */
export type MediaVideoReferenceRole = Schema.Schema.Type<
  typeof mediaVideoReferenceRoleSchema
>;
/** A supported wire resolution. The host refines it against the chosen model. */
export const mediaVideoResolutionSchema = /* @__PURE__ */ Schema.Literals([
  "480p",
  "720p",
  "768p",
  "1080p",
  "4k",
]);
/** Provider-independent resolution selector. */
export type MediaVideoResolution = Schema.Schema.Type<
  typeof mediaVideoResolutionSchema
>;
/** A supported wire aspect. The host refines it against the chosen model. */
export const mediaVideoAspectRatioSchema = /* @__PURE__ */ Schema.Literals([
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
  "21:9",
  "9:21",
]);
/** Provider-independent requested aspect selector. */
export type MediaVideoAspectRatio = Schema.Schema.Type<
  typeof mediaVideoAspectRatioSchema
>;
const referenceSchema = /* @__PURE__ */ Schema.Struct({
  /** Omit for the selected Computer; a named Computer requires its own authorization. */
  computerId: /* @__PURE__ */ Schema.optional(/* @__PURE__ */ text(256)),
  path: /* @__PURE__ */ text(4_096),
  role: /* @__PURE__ */ Schema.optional(mediaVideoReferenceRoleSchema),
});
/** Path-only video reference. The host supplies Computer authority. */
export const mediaVideoReferenceSchema = /* @__PURE__ */ Schema.Struct({
  /** Computer-relative image path. */
  path: /* @__PURE__ */ text(4_096),
  /** First frame, last frame or reference-image mode. */
  role: mediaVideoReferenceRoleSchema,
});
/** One path-only video reference. */
export type MediaVideoReference = Schema.Schema.Type<
  typeof mediaVideoReferenceSchema
>;

const resultReferenceSchema = /* @__PURE__ */ Schema.Struct({
  computerId: /* @__PURE__ */ text(256),
  path: /* @__PURE__ */ text(4_096),
});

const modelInputSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    defaultHeight: positiveInteger,
    defaultSteps: /* @__PURE__ */ Schema.NullOr(nonNegativeInteger),
    defaultWidth: positiveInteger,
    dimensions: /* @__PURE__ */ Schema.Literals(["none", "own"]),
    // Absent means no guidance, exactly like null: a host's own catalogue may omit it.
    guidance: /* @__PURE__ */ Schema.NullOr(
      /* @__PURE__ */ Schema.Struct({
        default: nonNegativeNumber,
        max: positiveNumber,
        min: nonNegativeNumber,
      }),
    ).pipe(Schema.optionalKey),
    maxDimension: /* @__PURE__ */ Schema.NullOr(positiveInteger),
    maxDimensionDocumented: Schema.Boolean,
    maxReferences: nonNegativeInteger,
    maxSteps: /* @__PURE__ */ Schema.NullOr(positiveInteger),
    referenceDimension: /* @__PURE__ */ Schema.NullOr(positiveInteger),
    referenceField: /* @__PURE__ */ Schema.NullOr(/* @__PURE__ */ text(256)),
    referenceFormat: /* @__PURE__ */ Schema.Literals(["png", "webp"]),
    steps: /* @__PURE__ */ Schema.Literals(["steps", "num_steps", "fixed"]),
    transport: /* @__PURE__ */ Schema.Literals(["json", "multipart"]),
  }))();

/** Host-described video capabilities and costs. This is wire grammar, not a catalog. */
export const mediaVideoModelSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    /** Smallest duration; the durations list owns exact membership. */
    minSeconds: positiveInteger,
    /** Largest duration. */
    maxSeconds: positiveInteger,
    /** Default whole seconds. */
    defaultSeconds: positiveInteger,
    /** Exact admitted duration values. */
    durations: /* @__PURE__ */ Schema.Array(positiveInteger),
    /** Provider translation family. */
    provider: /* @__PURE__ */ Schema.Literals(["seedance", "veo", "minimax"]),
    /** Resolution/aspect selectors and nominal dimensions. */
    formats: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Struct({
        /** Provider resolution selector. */
        resolution: mediaVideoResolutionSchema,
        /** Requested aspect selector. */
        aspectRatio: mediaVideoAspectRatioSchema,
        /** Nominal width, not measured MP4 dimensions. */
        width: positiveInteger,
        /** Nominal height, not measured MP4 dimensions. */
        height: positiveInteger,
      }),
    ),
    /** Default resolution. */
    defaultResolution: mediaVideoResolutionSchema,
    /** Default requested aspect. */
    defaultAspectRatio: mediaVideoAspectRatioSchema,
    /** Whether the model documents an audio on/off choice. */
    supportsAudio: Schema.Boolean,
    /** Audio default, or null when the provider default is undocumented. */
    defaultGenerateAudio: /* @__PURE__ */ Schema.NullOr(Schema.Boolean),
    /** Roles admitted by this model. */
    referenceRoles: /* @__PURE__ */ Schema.Array(mediaVideoReferenceRoleSchema),
    /** Maximum images in reference-image mode. */
    maxReferenceImages: nonNegativeInteger,
    /** Audio clips accepted as references, or null when the model takes none. */
    audioReferences: /* @__PURE__ */ Schema.NullOr(
      /* @__PURE__ */ Schema.Struct({
        /** Most clips in one request. */
        max: positiveInteger,
        /** Longest total duration of all clips, in seconds. */
        totalSeconds: positiveInteger,
      }),
    ),
    /** Resolutions admitting reference-image mode. */
    referenceResolutions: /* @__PURE__ */ Schema.Array(
      mediaVideoResolutionSchema,
    ),
    /** Host-described costs, where 1 USD is 100,000 milliunits. */
    prices: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Struct({
        /** Billed provider resolution. */
        resolution: mediaVideoResolutionSchema,
        /** Provider milliunits per silent output second. */
        silentMilliunitsPerSecond: positiveInteger,
        /** Provider milliunits per output second with audio. */
        audioMilliunitsPerSecond: positiveInteger,
      }),
    ),
  }))();
/** Immutable host-described video metadata. */
export type MediaVideoModel = Schema.Schema.Type<typeof mediaVideoModelSchema>;

/** Host-described speech or music capabilities and cost. */
export const mediaAudioModelSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    /** Provider translation family. */
    provider: /* @__PURE__ */ Schema.Literal("elevenlabs"),
    /** Speech reads the prompt aloud; music composes from it. */
    mode: /* @__PURE__ */ Schema.Literals(["speech", "music"]),
    /** Premade voices; empty for music. */
    voices: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Struct({
        id: /* @__PURE__ */ text(64),
        label: /* @__PURE__ */ text(128),
      }),
    ),
    /** Voice used when none is chosen; null for music. */
    defaultVoiceId: /* @__PURE__ */ Schema.NullOr(/* @__PURE__ */ text(64)),
    /** Music length bounds in whole seconds; null for speech. */
    seconds: /* @__PURE__ */ Schema.NullOr(
      /* @__PURE__ */ Schema.Struct({
        min: positiveInteger,
        max: positiveInteger,
        default: positiveInteger,
      }),
    ),
    /** Provider milliunits per billed unit; 1 USD is 100,000 milliunits. */
    milliunitsPerUnit: positiveInteger,
  }))();
/** Immutable host-described audio metadata. */
export type MediaAudioModel = Schema.Schema.Type<typeof mediaAudioModelSchema>;

/**
 * Host-described facts of a model that edits one source image instead of
 * generating from a prompt: remove a background, or upscale.
 */
export const mediaTransformSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    /** What the operation does to its source image. */
    operation: /* @__PURE__ */ Schema.Literals([
      "remove_background",
      "upscale",
    ]),
    /** The host's limits on the one source image, checked before any paid call. */
    source: /* @__PURE__ */ Schema.Struct({
      /** Accepted source encodings. */
      formats: /* @__PURE__ */ Schema.Array(
        /* @__PURE__ */ Schema.Literals(["png", "jpeg", "webp"]),
      ),
      /** Largest source in bytes. */
      maxBytes: positiveInteger,
      /** Largest source in pixels. */
      maxPixels: positiveInteger,
    }),
    /** Output size in megapixels chosen when none is given; null when the operation has no size. */
    defaultMegapixels: /* @__PURE__ */ Schema.NullOr(positiveInteger),
    /** Provider milliunits per image when the price does not depend on size, else null; 1 USD is 100,000 milliunits. */
    milliunits: /* @__PURE__ */ Schema.NullOr(positiveInteger),
    /** Output sizes offered with their provider milliunits; empty for a flat price. */
    sizes: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Struct({
        /** Output size in megapixels. */
        megapixels: positiveInteger,
        /** Provider milliunits for one image at this size. */
        milliunits: positiveInteger,
      }),
    ),
  }))();
/** Immutable host-described source-image operation metadata. */
export type MediaTransform = Schema.Schema.Type<typeof mediaTransformSchema>;

/** Validates one model row of the host's Media catalog. */
export const mediaModelSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    id: /* @__PURE__ */ text(256),
    input: modelInputSchema,
    kind: /* @__PURE__ */ Schema.Literals(["image", "video", "audio"]),
    label: /* @__PURE__ */ text(512),
    /** Maximum prompt length in characters for this model. */
    maxPromptLength: positiveInteger,
    tier: /* @__PURE__ */ Schema.Literals([
      "draft",
      "balanced",
      "premium",
      "max",
    ]),
    outputFormats: /* @__PURE__ */ Schema.Array(
      /* @__PURE__ */ Schema.Literals(["png", "jpeg", "webp"]),
    ).pipe(/* @__PURE__ */ Schema.check(/* @__PURE__ */ Schema.isMaxLength(3))),
    sizes: /* @__PURE__ */ Schema.NullOr(
      /* @__PURE__ */ Schema.Array(
        /* @__PURE__ */ Schema.String.pipe(
          /* @__PURE__ */ Schema.check(
            /* @__PURE__ */ Schema.isPattern(/^\d+x\d+$/u),
          ),
        ),
      ),
    ),
    video: /* @__PURE__ */ Schema.NullOr(mediaVideoModelSchema),
    /** Speech or music constraints, or null for a picture or video model. */
    audio: /* @__PURE__ */ Schema.NullOr(mediaAudioModelSchema),
    /** Source-image operation facts, or null for a model that generates from a prompt. */
    transform: /* @__PURE__ */ Schema.NullOr(mediaTransformSchema),
    /** The unit one generation bills in; cost per unit depends on the settings. */
    billingUnit: /* @__PURE__ */ Schema.Literals([
      "image",
      "video_second",
      "audio_second",
      "audio_character_block",
    ]),
  }))();

/** One generation model as the host describes it: identity, tier, input
 * limits and supported output formats. The host owns the catalog. */
export type MediaModel = Schema.Schema.Type<typeof mediaModelSchema>;

const modelsSchema = /* @__PURE__ */ (() => Schema.Array(mediaModelSchema))();
const descriptionSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    [Symbol.dispose]: /* @__PURE__ */ Schema.optional(Schema.Unknown),
    computerId: /* @__PURE__ */ text(256),
    models: modelsSchema,
    canGenerate: Schema.Boolean,
  }))();
/**
 * Schema ceiling for reference images in one request: the largest per-model
 * limit (GPT Image 2 takes 16). The host's catalog `maxReferences` is the
 * authoritative per-model limit and is enforced after this parse.
 */
export const MAX_MEDIA_REFERENCES = 16;
/** Video reference images: every verified video model's catalog value is 4. */
export const MAX_VIDEO_REFERENCES = 4;

/** Structural ceiling for a prompt; each model's own limit is the host's. */
const MAX_SELECTION_PROMPT_LENGTH = 32_000;

/**
 * Validates the shape of an App's generation settings. Model-specific limits
 * (sizes, steps, durations, reference counts) and defaults are the host's:
 * it checks the selection against its catalog when it accepts a generation.
 */
export const mediaGenerationSelectionSchema = /* @__PURE__ */ Schema.Struct({
  model: /* @__PURE__ */ text(256),
  /** Bounded by the host against the chosen model; speech models take the longest text. */
  prompt: /* @__PURE__ */ text(MAX_SELECTION_PROMPT_LENGTH),
  /** Picture and video size; audio has none. */
  width: /* @__PURE__ */ Schema.optional(
    /* @__PURE__ */ positiveInteger.pipe(
      /* @__PURE__ */ Schema.check(
        /* @__PURE__ */ Schema.isLessThanOrEqualTo(5_040),
      ),
    ),
  ),
  height: /* @__PURE__ */ Schema.optional(
    /* @__PURE__ */ positiveInteger.pipe(
      /* @__PURE__ */ Schema.check(
        /* @__PURE__ */ Schema.isLessThanOrEqualTo(5_040),
      ),
    ),
  ),
  /** Speech models only: a catalog voice; the model's default when omitted. */
  voice: /* @__PURE__ */ Schema.optional(/* @__PURE__ */ text(64)),
  steps: /* @__PURE__ */ Schema.optional(positiveInteger),
  durationSeconds: /* @__PURE__ */ Schema.optional(positiveInteger),
  /** Upscale only: the output size in megapixels, one of the model's offered sizes. */
  targetMegapixels: /* @__PURE__ */ Schema.optional(positiveInteger),
  resolution: /* @__PURE__ */ Schema.optional(mediaVideoResolutionSchema),
  aspectRatio: /* @__PURE__ */ Schema.optional(mediaVideoAspectRatioSchema),
  generateAudio: /* @__PURE__ */ Schema.optional(Schema.Boolean),
  /** Seedance only: the references are AI-generated or virtual characters. */
  useVirtualAvatar: /* @__PURE__ */ Schema.optional(Schema.Boolean),
  references: /* @__PURE__ */ Schema.optional(
    /* @__PURE__ */ Schema.Array(referenceSchema).pipe(
      /* @__PURE__ */ Schema.check(
        /* @__PURE__ */ Schema.isMaxLength(MAX_MEDIA_REFERENCES),
      ),
    ),
  ),
});
/** An App's generation settings: model, prompt, size and optional steps,
 * duration and Computer-relative reference paths. */
export type MediaGenerationSelection = Schema.Schema.Type<
  typeof mediaGenerationSelectionSchema
>;

/** Path-only video selection. Model defaults and combination refinements remain host-owned. */
export const mediaVideoSelectionSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    /** Host catalog model identifier. */
    model: /* @__PURE__ */ text(256),
    /** Host-bounded prompt. */
    prompt: /* @__PURE__ */ text(2_048),
    /** Optional provider resolution selector. */
    resolution: /* @__PURE__ */ Schema.optional(mediaVideoResolutionSchema),
    /** Optional requested aspect selector. */
    aspectRatio: /* @__PURE__ */ Schema.optional(mediaVideoAspectRatioSchema),
    /** Whole seconds, 4 through 15; the host checks exact model membership. */
    durationSeconds: /* @__PURE__ */ Schema.optional(
      /* @__PURE__ */ positiveInteger.pipe(
        /* @__PURE__ */ Schema.check(
          /* @__PURE__ */ Schema.isGreaterThanOrEqualTo(4),
        ),
        /* @__PURE__ */ Schema.check(
          /* @__PURE__ */ Schema.isLessThanOrEqualTo(15),
        ),
      ),
    ),
    /** Explicit audio choice. The host owns omitted defaults. */
    generateAudio: /* @__PURE__ */ Schema.optional(Schema.Boolean),
    /** Seedance only: the references are AI-generated or virtual characters. */
    useVirtualAvatar: /* @__PURE__ */ Schema.optional(Schema.Boolean),
    /** At most four paths with explicit frame/reference roles. */
    references: /* @__PURE__ */ Schema.optional(
      /* @__PURE__ */ Schema.Array(mediaVideoReferenceSchema).pipe(
        /* @__PURE__ */ Schema.check(
          /* @__PURE__ */ Schema.isMaxLength(MAX_VIDEO_REFERENCES),
        ),
      ),
    ),
  }))();
/** App-selected video parameters without host authority or output-path claims. */
export type MediaVideoSelection = Schema.Schema.Type<
  typeof mediaVideoSelectionSchema
>;

/** Public diagnostic stages a host may name when a generation fails. */
export const mediaFailureStages = [
  "admission",
  "generation-authorization",
  "settings",
  "estimate",
  "billing",
  "operation",
  "provider",
  "normalization",
  "artifact",
  "destination-authorization",
  "destination-write",
] as const;

/** Validates a generation input envelope; settings are parsed separately. */
export const mediaGenerationInputWireSchema = /* @__PURE__ */ Schema.Struct({
  destination: /* @__PURE__ */ Schema.Struct({
    path: /* @__PURE__ */ text(4_096),
  }),
  settings: Schema.Unknown,
});

/** Completed image or video metadata saved to a host-admitted destination. */
export const mediaGenerationResultSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    // Cap'n Web decorates returned object envelopes with a disposal owner.
    [Symbol.dispose]: /* @__PURE__ */ Schema.optional(Schema.Unknown),
    bytes: positiveInteger,
    costMilliunits: nonNegativeInteger,
    destination: resultReferenceSchema,
    format: /* @__PURE__ */ Schema.Literals([
      "png",
      "jpeg",
      "gif",
      "webp",
      "mp4",
      "mp3",
    ]),
    height: /* @__PURE__ */ Schema.optional(positiveInteger),
    model: /* @__PURE__ */ text(256),
    width: /* @__PURE__ */ Schema.optional(positiveInteger),
  }))();
/** Completed native MEDIA video result, with a host-admitted destination. */
export const mediaVideoResultSchema = /* @__PURE__ */ (() =>
  Schema.Struct({
    ...mediaGenerationResultSchema.fields,
    /** Bounded fetched video encoding. */
    format: /* @__PURE__ */ Schema.Literal("mp4"),
  }))();
/** Completed video metadata. */
export type MediaVideoResult = Schema.Schema.Type<
  typeof mediaVideoResultSchema
>;
/** Validates the typed failure a host reports for a generation attempt. */
export const mediaGenerationFailureSchema = /* @__PURE__ */ z.strictObject({
  message: /* @__PURE__ */ z.string().min(1).max(512),
  stage: /* @__PURE__ */ z.optional(/* @__PURE__ */ z.enum(mediaFailureStages)),
  /** Safe provider facts decoded by the one canonical Media grammar. */
  provider: /* @__PURE__ */ z.optional(mediaProviderDiagnosticSchema),
  code: /* @__PURE__ */ z.enum([
    "CANCELLED",
    "CAPABILITY_DENIED",
    "CAPABILITY_REVOKED",
    "DAILY_LIMIT_REACHED",
    "DISCONNECTED",
    "HOST_FAILURE",
    "IDENTITY",
    "INSUFFICIENT_CREDIT",
    "INVALID_ARGUMENT",
    "MEDIA_PROVIDER_FAILURE",
    "MEDIA_PROVIDER_FAILURE_UNCHARGED",
    "PROTOCOL",
    "SAFETY_FILTER_REFUSED",
    "SETUP_REQUIRED",
    "TIMEOUT",
  ]),
  retryable: z.boolean(),
  /** Names the missing setup for `SETUP_REQUIRED`, in plain words. */
  need: /* @__PURE__ */ z.optional(z.string().min(1).max(80)),
  /** The host's stated cause, when it named one. */
  reason: /* @__PURE__ */ z.optional(appFailureReasonSchema),
  /** The host log reference for its own failure. */
  ref: /* @__PURE__ */ z.optional(failureReferenceSchema),
});
const outcomeSchema = /* @__PURE__ */ Schema.Union([
  /* @__PURE__ */ Schema.Struct({
    [Symbol.dispose]: /* @__PURE__ */ Schema.optional(Schema.Unknown),
    kind: /* @__PURE__ */ Schema.Literal("succeeded"),
    result: mediaGenerationResultSchema,
  }),
  /* @__PURE__ */ Schema.Struct({
    [Symbol.dispose]: /* @__PURE__ */ Schema.optional(Schema.Unknown),
    kind: /* @__PURE__ */ Schema.Literal("failed"),
    failure: /* @__PURE__ */ Schema.declare(
      (value): value is MediaGenerationFailure =>
        mediaGenerationFailureSchema.safeParse(value).success,
    ),
  }),
]);

const mediaAttemptHandleSchema = /* @__PURE__ */ rpcHandleSchema({
  reference: /* @__PURE__ */ rpcMethod(
    /* @__PURE__ */ rpcDataSchema(
      /* @__PURE__ */ z
        .unknown()
        .transform((value) =>
          Schema.decodeUnknownSync(mediaGenerationReferenceSchema)(value),
        ),
    ),
  ),
  generate: /* @__PURE__ */ rpcMethod(
    /* @__PURE__ */ rpcDataSchema(
      /* @__PURE__ */ z.unknown().transform((value) => {
        const outcome = Schema.decodeUnknownSync(outcomeSchema, {
          onExcessProperty: "error",
        })(value);
        return outcome.kind === "succeeded"
          ? {
              kind: outcome.kind,
              result: {
                bytes: outcome.result.bytes,
                costMilliunits: outcome.result.costMilliunits,
                destination: outcome.result.destination,
                format: outcome.result.format,
                ...(outcome.result.height !== undefined && {
                  height: outcome.result.height,
                }),
                model: outcome.result.model,
                ...(outcome.result.width !== undefined && {
                  width: outcome.result.width,
                }),
              },
            }
          : { kind: outcome.kind, failure: outcome.failure };
      }),
    ),
  ),
});

/** Capability contract for generating Media (images or video). Apps
 * declare it to request access; openMediaGeneration uses it to obtain
 * the host's handle. */
export const mediaGeneration: CapabilityContract<MediaGenerationHandle> =
  /* @__PURE__ */ defineCapability(
    "media.generation",
    5,
    /* @__PURE__ */ z.lazy(() =>
      rpcHandleSchema({
        describe: rpcMethod(
          rpcDataSchema(
            z.unknown().transform((value) => {
              const { computerId, canGenerate, models } =
                Schema.decodeUnknownSync(descriptionSchema, {
                  onExcessProperty: "error",
                })(value);
              return { computerId, canGenerate, models };
            }),
          ),
        ),
        quote: rpcMethod(
          rpcDataSchema(
            z.strictObject({
              costMilliunits: z
                .number()
                .int()
                .nonnegative()
                .max(Number.MAX_SAFE_INTEGER),
            }),
          ),
        ).optional(),
        createAttempt: rpcMethod(mediaAttemptHandleSchema),
        restoreAttempt: rpcMethod(mediaAttemptHandleSchema),
        cancelAttempt: rpcVoid,
      }),
    ),
  );

/** Whether one generated Print has a public link, and what that link shows. */
export const mediaShareStatusSchema = /* @__PURE__ */ (() =>
  z.union([
    /* @__PURE__ */ z.strictObject({
      shared: /* @__PURE__ */ z.literal(false),
    }),
    /* @__PURE__ */ z.strictObject({
      shared: /* @__PURE__ */ z.literal(true),
      /** The public, read-only page; anyone with it can see this one Print. */
      url: /* @__PURE__ */ z.url(),
      /** The page shows the prompt only when its owner chose to. */
      showPrompt: /* @__PURE__ */ z.boolean(),
    }),
  ]))();
/** A Print's share state as the host reports it. */
export type MediaShareStatus = z.output<typeof mediaShareStatusSchema>;

/** Turn a public link on for one generated Print. */
export const mediaShareInputSchema = /* @__PURE__ */ (() =>
  z.strictObject({
    /** The generation's request identity (a Print's `printId`). */
    requestId: /* @__PURE__ */ z.string().min(1).max(256),
    showPrompt: /* @__PURE__ */ z.boolean(),
    /** Where the Print's file is now. The link ends when that file does. */
    path: /* @__PURE__ */ z.string().min(1).max(4096),
  }))();
/** What to share and whether to show its prompt. */
export type MediaShareInput = z.output<typeof mediaShareInputSchema>;

/** Host handle behind the `media.share` capability. */
export type MediaShareHandle = Readonly<{
  /** Read whether this Print has a live public link. */
  status(requestId: string): Promise<MediaShareStatus>;
  /** Turn a public link on; repeating it returns the live link unchanged. */
  share(input: MediaShareInput): Promise<MediaShareStatus>;
  /** Stop sharing; the link stops working at once. */
  stop(requestId: string): Promise<MediaShareStatus>;
}>;

/**
 * Capability contract for public links to generated Media. Off by default
 * per output; the host keeps the link, the bytes it serves and who may change
 * it.
 */
export const mediaShare: CapabilityContract<MediaShareHandle> =
  /* @__PURE__ */ defineCapability(
    "media.share",
    1,
    /* @__PURE__ */ z.lazy(() =>
      rpcHandleSchema({
        status: rpcMethod(rpcDataSchema(mediaShareStatusSchema)),
        share: rpcMethod(rpcDataSchema(mediaShareStatusSchema)),
        stop: rpcMethod(rpcDataSchema(mediaShareStatusSchema)),
      }),
    ),
  );

/** Parse a value received from the host and turn schema failures into the
 * transport-safe Agar error used by the other capability helpers. */
function decode<T>(schema: Schema.Codec<T>, value: T): T {
  try {
    return Schema.decodeUnknownSync(schema, {
      onExcessProperty: "error",
    })(value);
  } catch (cause) {
    throw new AppError("The Media capability returned malformed data", {
      cause,
      code: "PROTOCOL",
      retryable: false,
    });
  }
}

function capabilityFailure(cause: unknown): AppError {
  if (cause instanceof AppError) return cause;
  return new AppError("The Media capability failed", {
    cause,
    code: "HOST_FAILURE",
    retryable: true,
  });
}

function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw new AppError("Media generation was cancelled", {
    code: "CANCELLED",
    retryable: false,
  });
}

/** Decode and normalize a typed input envelope; storage parses the envelope first. */
export function parseMediaGenerationInput(
  input: Schema.Schema.Type<typeof mediaGenerationInputWireSchema>,
): MediaGenerationInput {
  let parsed: Schema.Schema.Type<typeof mediaGenerationInputWireSchema>;
  try {
    parsed = Schema.decodeUnknownSync(mediaGenerationInputWireSchema, {
      onExcessProperty: "error",
    })(input);
  } catch (cause) {
    throw new AppError("Media generation input is invalid", {
      cause,
      code: "INVALID_ARGUMENT",
      retryable: false,
    });
  }

  let settings: MediaGenerationSelection;
  try {
    settings = normalizeSelection(
      Schema.decodeUnknownSync(mediaGenerationSelectionSchema, {
        onExcessProperty: "error",
      })(parsed.settings),
    );
  } catch (cause) {
    throw new AppError("Media generation settings are invalid", {
      cause,
      code: "INVALID_ARGUMENT",
      retryable: false,
    });
  }
  const destination = { path: parsed.destination.path.trim() };
  if (destination.path.length === 0)
    throw new AppError("Media generation destination is invalid", {
      code: "INVALID_ARGUMENT",
      retryable: false,
    });
  return Object.freeze({
    destination: Object.freeze(destination),
    settings,
  });
}

/** The selection a quote carries, normalized like a generation's. */
function parseQuoteSelection(
  settings: MediaGenerationSelection,
): MediaGenerationSelection {
  try {
    return normalizeSelection(
      Schema.decodeUnknownSync(mediaGenerationSelectionSchema, {
        onExcessProperty: "error",
      })(settings),
    );
  } catch (cause) {
    throw new AppError("Media generation settings are invalid", {
      cause,
      code: "INVALID_ARGUMENT",
      retryable: false,
    });
  }
}

/** A selection being assembled before it is frozen. */
type SelectionDraft = {
  -readonly [K in keyof MediaGenerationSelection]: MediaGenerationSelection[K];
};

/** Trim the text fields the host compares; blank text is invalid. */
function normalizeSelection(
  selection: MediaGenerationSelection,
): MediaGenerationSelection {
  const trimmed = (value: string, name: string) => {
    const result = value.trim();
    if (result.length === 0) throw new Error(`${name} must not be blank`);
    return result;
  };
  const normalized: SelectionDraft = {
    model: trimmed(selection.model, "model"),
    prompt: trimmed(selection.prompt, "prompt"),
  };
  if (selection.width !== undefined) normalized.width = selection.width;
  if (selection.height !== undefined) normalized.height = selection.height;
  if (selection.voice !== undefined)
    normalized.voice = trimmed(selection.voice, "voice");
  if (selection.steps !== undefined) normalized.steps = selection.steps;
  if (selection.durationSeconds !== undefined)
    normalized.durationSeconds = selection.durationSeconds;
  if (selection.targetMegapixels !== undefined)
    normalized.targetMegapixels = selection.targetMegapixels;
  if (selection.resolution !== undefined)
    normalized.resolution = selection.resolution;
  if (selection.aspectRatio !== undefined)
    normalized.aspectRatio = selection.aspectRatio;
  if (selection.generateAudio !== undefined)
    normalized.generateAudio = selection.generateAudio;
  if (selection.useVirtualAvatar !== undefined)
    normalized.useVirtualAvatar = selection.useVirtualAvatar;
  if (selection.references !== undefined)
    normalized.references = Object.freeze(
      selection.references.map((reference) =>
        Object.freeze({
          ...reference,
          path: trimmed(reference.path, "reference"),
        }),
      ),
    );
  return Object.freeze(normalized);
}

/** The host owns the catalog; Agar checks only its shape and identity. */
function parseModels(value: readonly MediaModel[]): readonly MediaModel[] {
  const models = decode(modelsSchema, value);
  const seen = new Set<string>();
  for (const model of models) {
    if (seen.has(model.id))
      throw new AppError("The Media capability repeated a model", {
        code: "PROTOCOL",
        retryable: false,
      });
    seen.add(model.id);
  }
  return Object.freeze(models.map((model) => Object.freeze(model)));
}

function parseResult(
  value: MediaGenerationResult,
  request: MediaGenerationInput,
  computerId: string,
  /** A source-image operation's output size is the provider's, so its result names none. */
  sizeless: boolean,
): MediaGenerationResult {
  const result = decode(mediaGenerationResultSchema, value);
  if (
    result.model !== request.settings.model ||
    result.destination.computerId !== computerId ||
    result.destination.path !== request.destination.path ||
    result.width !== request.settings.width ||
    result.height !== request.settings.height ||
    (!sizeless &&
      (request.settings.width === undefined) !== (result.format === "mp3"))
  )
    throw new AppError("The Media capability returned an unrelated result", {
      code: "PROTOCOL",
      retryable: false,
    });
  return Object.freeze({
    bytes: result.bytes,
    costMilliunits: result.costMilliunits,
    destination: Object.freeze({ ...result.destination }),
    format: result.format,
    ...(result.height !== undefined && { height: result.height }),
    model: result.model,
    ...(result.width !== undefined && { width: result.width }),
  });
}

/** Discover the exact retained model catalog surfaced by the owner. */
export async function openMediaGeneration(
  capabilities: CapabilityDirectory,
): Promise<MediaGenerationSession> {
  try {
    const handle = capabilities.require(mediaGeneration);
    {
      using response = ownedRpcValue(await handle.describe());
      const description = decode(descriptionSchema, response.value);
      const computerId = description.computerId.trim();
      if (computerId.length === 0)
        throw new AppError("The Media capability returned no Computer", {
          code: "PROTOCOL",
          retryable: false,
        });
      const models = parseModels(description.models);
      const hostQuote = handle.quote?.bind(handle);
      const wrapAttempt = async (
        remote: MediaGenerationAttemptHandle,
      ): Promise<MediaGenerationAttempt> => {
        const owner = ownedRpcValue(remote);
        let reference: MediaGenerationReference;
        try {
          {
            using response = ownedRpcValue(await remote.reference());
            const parsed = decode(
              Schema.Struct({
                ...mediaGenerationReferenceSchema.fields,
                [Symbol.dispose]: Schema.optional(Schema.Unknown),
              }),
              response.value,
            );
            reference = {
              requestId: parsed.requestId,
              computerId: parsed.computerId,
            };
            if (reference.computerId !== computerId)
              throw new AppError("Media attempt belongs to another Computer", {
                code: "IDENTITY",
                retryable: false,
              });
          }
        } catch (cause) {
          owner[Symbol.dispose]();
          throw capabilityFailure(cause);
        }
        let disposed = false;
        return {
          reference: Object.freeze(reference),
          async generate(input, options = {}) {
            if (disposed)
              throw new AppError("Media generation attempt is closed", {
                code: "CAPABILITY_DENIED",
                retryable: false,
              });
            throwIfCancelled(options.signal);
            const request = parseMediaGenerationInput(input);
            const signal = options.signal;
            let onAbort: (() => void) | undefined;
            try {
              const generation =
                options.onStarted === undefined &&
                options.onDelivery === undefined
                  ? remote.generate(request)
                  : remote.generate(
                      request,
                      options.onStarted,
                      options.onDelivery,
                    );
              const response =
                signal === undefined
                  ? await generation
                  : await Promise.race([
                      generation,
                      new Promise<never>((_resolve, reject) => {
                        onAbort = () => {
                          reject(
                            new AppError("Media generation was cancelled", {
                              code: "CANCELLED",
                              retryable: false,
                            }),
                          );
                        };
                        signal.addEventListener("abort", onAbort, {
                          once: true,
                        });
                        if (signal.aborted) onAbort();
                      }),
                    ]);
              throwIfCancelled(signal);
              {
                using owned = ownedRpcValue(response);
                const outcome = decode(outcomeSchema, owned.value);
                if (outcome.kind === "failed")
                  throw new MediaGenerationError(outcome.failure);
                return parseResult(
                  outcome.result,
                  request,
                  computerId,
                  models.find((model) => model.id === request.settings.model)
                    ?.transform != null,
                );
              }
            } catch (cause) {
              throwIfCancelled(signal);
              throw capabilityFailure(cause);
            } finally {
              if (onAbort !== undefined)
                signal?.removeEventListener("abort", onAbort);
            }
          },
          [Symbol.dispose]() {
            if (disposed) return;
            disposed = true;
            owner[Symbol.dispose]();
          },
        };
      };
      return Object.freeze({
        computerId,
        canGenerate: description.canGenerate,
        models,
        /** Price these exact settings; nothing is started or held. Null when
         * the host cannot price. */
        async quote(settings: MediaGenerationSelection) {
          const selection = parseQuoteSelection(settings);
          if (hostQuote === undefined) return null;
          using response = ownedRpcValue(await hostQuote(selection));
          return Object.freeze({
            costMilliunits: response.value.costMilliunits,
          });
        },
        /** Start a fresh attempt scoped to this session's Computer. */
        async createAttempt() {
          return wrapAttempt(await handle.createAttempt());
        },
        /** Resume an attempt using a reference returned earlier in this
         * session; the reference must match this session's Computer. */
        async restoreAttempt(reference: MediaGenerationReference) {
          const parsed = decode(mediaGenerationReferenceSchema, reference);
          if (parsed.computerId !== computerId)
            throw new AppError(
              "Select the original Computer to retry this generation",
              {
                code: "IDENTITY",
                retryable: false,
              },
            );
          const attempt = await wrapAttempt(
            await handle.restoreAttempt(parsed),
          );
          if (attempt.reference.requestId !== parsed.requestId) {
            attempt[Symbol.dispose]();
            throw new AppError("Media restore changed the request identity", {
              code: "PROTOCOL",
              retryable: false,
            });
          }
          return attempt;
        },
        /** Stop an attempt of this session's Computer. */
        async cancelAttempt(reference: MediaGenerationReference) {
          const parsed = decode(mediaGenerationReferenceSchema, reference);
          if (parsed.computerId !== computerId)
            throw new AppError(
              "Select the original Computer to stop this generation",
              {
                code: "IDENTITY",
                retryable: false,
              },
            );
          try {
            await handle.cancelAttempt(parsed);
          } catch (cause) {
            throw capabilityFailure(cause);
          }
        },
      });
    }
  } catch (cause) {
    throw capabilityFailure(cause);
  }
}
