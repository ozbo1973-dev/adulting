import { updatePreferences } from "../preferences";
import type { SeedPart } from ".";

/** The demo user's preferences; its name ("Demo User") comes from signing it up. */
export const seedProfile: SeedPart = async ({ db, userId }) => {
  await updatePreferences(db, userId, { timeZone: "America/Denver" });
};
