import { describe, expect, it } from "vitest";
import { withDefaults, type SavedPreferences } from "./preferences";

/** Every preference saved as null, keyed off what `withDefaults` returns so a new one is included. */
const unset = Object.fromEntries(
  Object.keys(withDefaults(null)).map((key) => [key, null]),
) as NonNullable<SavedPreferences>;

describe("preferences with defaults", () => {
  it("gives every default when the user has set nothing", () => {
    expect(withDefaults(unset)).toEqual({
      timeZone: "UTC",
      baselinePromptDismissed: false,
      dueSoonDays: 30,
      dueSoonMiles: 500,
      appointmentReminderMinutes: [1440, 120],
      appointmentReminderEmails: true,
      reminderSendTime: "08:00",
      maintenanceReminderEmails: true,
      dueDateReminderEmails: true,
    });
  });

  it("gives every default when the user has no preferences saved at all", () => {
    expect(withDefaults(null)).toEqual(withDefaults(unset));
  });

  it("keeps the preferences the user has set", () => {
    expect(
      withDefaults({
        ...unset,
        timeZone: "America/Denver",
        dueSoonDays: 14,
        reminderSendTime: "18:30",
        appointmentReminderEmails: false,
        appointmentReminderMinutes: [15],
      }),
    ).toMatchObject({
      timeZone: "America/Denver",
      dueSoonDays: 14,
      dueSoonMiles: 500,
      reminderSendTime: "18:30",
      appointmentReminderEmails: false,
      appointmentReminderMinutes: [15],
    });
  });
});
