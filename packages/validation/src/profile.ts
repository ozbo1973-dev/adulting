import { z } from "zod";

// The contract for /api/v1/me and /api/v1/preferences, shared by the API and the web app.

export const NAME_MAX_LENGTH = 100;

export const nameSchema = z
  .string()
  .trim()
  .min(1, "Enter your name")
  .max(NAME_MAX_LENGTH, `Use at most ${NAME_MAX_LENGTH} characters`);

/** Fields of the signed-in user's profile that they can change; email changes are not offered yet. */
export const profileUpdateSchema = z.strictObject({ name: nameSchema });

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/** Canonical IANA name for a time zone Intl knows, or undefined. Accepts any casing ("america/denver"). */
function canonicalTimeZone(value: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export const timeZoneSchema = z.string().transform((value, ctx) => {
  const canonical = canonicalTimeZone(value);
  if (canonical === undefined) {
    ctx.addIssue({ code: "custom", message: "Choose a valid time zone" });
    return z.NEVER;
  }
  return canonical;
});

/** Each preference and the values it takes. A new preference is a new key here and a new column on `user_preferences`. */
const preferenceSchemas = {
  timeZone: timeZoneSchema,
  /** Whether the user dismissed Year Totals' prompt to add a Baseline. */
  baselinePromptDismissed: z.boolean(),
};

/**
 * Every preference, as the API returns it. Null means the user hasn't set it; the time zone is set from
 * the browser's on the user's first visit.
 */
export type Preferences = { [K in keyof typeof preferenceSchemas]: z.output<(typeof preferenceSchemas)[K]> | null };

/** A partial update: only the preferences sent change. A preference can be changed but not unset. */
export const preferencesUpdateSchema = z.strictObject(preferenceSchemas).partial();

export type PreferencesUpdate = z.infer<typeof preferencesUpdateSchema>;
