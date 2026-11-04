import { describe, expect, it } from "vitest";
import { withDefaults } from "./preferences";

const unset = {
  timeZone: null,
  baselinePromptDismissed: null,
  dueSoonDays: null,
  dueSoonMiles: null,
  appointmentReminderMinutes: null,
  appointmentReminderEmails: null,
  reminderSendTime: null,
  maintenanceReminderEmails: null,
  dueDateReminderEmails: null,
};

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
