import * as z from "zod";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "../settings.js";

/**
 * The jobs a person can give an App on this page. The desktop is not one of
 * them: the App that draws it has full access, so the host asks for that.
 */
export const defaultAppRoles = [
  "inbox",
  "files",
  "media",
  "sessions",
  "terminal",
  "pages",
  "settings",
] as const;
/**
 * Jobs added later. They travel beside the first record, which a Settings
 * built before them reads exactly.
 */
export const addedAppRoles = ["repositories", "store"] as const;
const role = z.enum([...defaultAppRoles, ...addedAppRoles]);
/** One job an App can have. */
export type DefaultAppRole = z.output<typeof role>;

const surfaceId = z.string().min(1).max(256);
const app = z.object({
  /** The App's key in the App list; also what a choice sends back. */
  surfaceId,
  name: z.string(),
});

/** What the Default Apps page asks its host for. */
export const defaultsActions = {
  /** Every App that can be chosen, and what is chosen now. */
  list: settingsRead(
    "defaults.list",
    noInput,
    z.object({
      apps: z.array(
        app.extend({
          /** The name of its icon, or null for none. */
          icon: z.string().nullable(),
          /** The jobs this App can do. */
          roles: z.array(z.string()),
        }),
      ),
      /** The App that has each job now; null when none can do it. */
      chosen: z.record(z.enum(defaultAppRoles), surfaceId.nullable()),
      /** The same for the later jobs; absent from a host without them. */
      added: z.record(z.enum(addedAppRoles), surfaceId.nullable()).optional(),
      desktop: z.object({
        /** The App that draws the desktop now; null for the host's own. */
        current: surfaceId.nullable(),
        /** Apps the owner already approved to draw it. */
        approved: z.array(app),
        /** Apps that want to draw it and are not approved yet. */
        waiting: z.array(
          app.extend({
            /** Where Settings shows what this App may do. */
            appKey: surfaceId,
          }),
        ),
      }),
    }),
  ),
  /** Give one job to an App. */
  choose: settingsChange(
    "defaults.choose",
    z.strictObject({ role, surfaceId }),
    noInput,
  ),
  /** Have another App draw the desktop, or null for the host's own. */
  chooseDesktop: settingsQuestion(
    "defaults.choose-desktop",
    z.strictObject({ surfaceId: surfaceId.nullable() }),
  ),
};
