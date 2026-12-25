import {
  agentColorsSchema,
  avatarEnvelopeSchema,
} from "@fungi.computer/sprite/avatar";
import * as z from "zod";
import { noInput, settingsChange, settingsRead } from "../settings.js";

/** A person's character and the colors their new Agents get. */
const look = z.strictObject({
  avatar: avatarEnvelopeSchema,
  agentColors: agentColorsSchema,
});

/** What the Avatar page reads and changes, for the person using it. */
export const avatarActions = {
  /** The saved look, or null before the first save. */
  read: settingsRead(
    "avatar.read",
    noInput,
    z.object({ look: look.nullable() }),
  ),
  save: settingsChange(
    "avatar.save",
    z.strictObject({ look }),
    z.object({ look }),
  ),
};
