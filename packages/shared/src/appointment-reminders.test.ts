import { describe, expect, it } from "vitest";
import { appointmentReminder, appointmentReminderSends, reminderOffsetLabel } from "./appointment-reminders";

const oilChange = {
  id: "5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b",
  // 09:30 in Denver.
  startsAt: new Date("2026-10-28T15:30:00Z"),
};

describe("appointmentReminderSends", () => {
  it("is one send per offset, that long before the Appointment starts, keyed by the Appointment, its start and the offset", () => {
    expect(appointmentReminderSends({ ...oilChange, reminderMinutes: [1440, 120] })).toEqual([
      {
        deliveryKey: "appointment:5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b:1793201400000:1440",
        sendAt: new Date("2026-10-27T15:30:00Z"),
      },
      {
        deliveryKey: "appointment:5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b:1793201400000:120",
        sendAt: new Date("2026-10-28T13:30:00Z"),
      },
    ]);
  });

  it("is none when the Appointment has no Reminders", () => {
    expect(appointmentReminderSends({ ...oilChange, reminderMinutes: [] })).toEqual([]);
  });

  it("keys a send anew once the Appointment moves, so a Reminder sent for the old time is sent again for the new one", () => {
    const [before] = appointmentReminderSends({ ...oilChange, reminderMinutes: [120] });
    const [after] = appointmentReminderSends({
      ...oilChange,
      startsAt: new Date("2026-10-29T15:30:00Z"),
      reminderMinutes: [120],
    });

    expect(after!.deliveryKey).not.toBe(before!.deliveryKey);
  });
});

describe("reminderOffsetLabel", () => {
  it.each([
    [0, "At the start"],
    [1, "1 minute before"],
    [15, "15 minutes before"],
    [60, "1 hour before"],
    [120, "2 hours before"],
    [90, "90 minutes before"],
    [1440, "1 day before"],
    [2880, "2 days before"],
    [1500, "25 hours before"],
    [10080, "1 week before"],
    [20160, "2 weeks before"],
  ])("names %i minutes before as %s, in the largest unit that's whole", (minutes, label) => {
    expect(reminderOffsetLabel(minutes)).toBe(label);
  });
});

describe("appointmentReminder", () => {
  const dentist = {
    title: "Dentist cleaning",
    date: "2026-10-28",
    time: "09:30",
    timeZone: "America/Denver",
    location: null,
  };

  it("names the Appointment and when it is, on its own wall clock", () => {
    expect(appointmentReminder(dentist, "America/Denver")).toEqual({
      title: "Dentist cleaning",
      body: "Wed, Oct 28, 2026, 9:30 AM",
    });
  });

  it("says where it is, and its time zone when the user's is now another", () => {
    expect(appointmentReminder({ ...dentist, location: "Elm Street Dental" }, "America/New_York")).toEqual({
      title: "Dentist cleaning",
      body: "Wed, Oct 28, 2026, 9:30 AM (America/Denver) at Elm Street Dental",
    });
  });
});
