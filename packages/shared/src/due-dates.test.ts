import { describe, expect, it } from "vitest";
import { dueDateOccurrenceStatus, dueDateOccurrences, dueDateReminder, dueDateReminderSends, dueDateStatus } from "./due-dates";

describe("dueDateOccurrences", () => {
  it("gives a Due Date without a repeat its one date, once it's on or after `from`", () => {
    const once = { date: "2026-11-15", repeat: null };

    expect(dueDateOccurrences(once, "2026-10-25", "2027-12-31")).toEqual(["2026-11-15"]);
    expect(dueDateOccurrences(once, "2026-11-15", "2027-12-31")).toEqual(["2026-11-15"]);
    expect(dueDateOccurrences(once, "2026-11-16", "2027-12-31")).toEqual([]);
    expect(dueDateOccurrences(once, "2026-10-01", "2026-11-14")).toEqual([]);
  });

  it("repeats monthly on the same day, from `from` to `until`", () => {
    const rent = { date: "2026-01-01", repeat: "monthly" as const };

    expect(dueDateOccurrences(rent, "2026-10-25", "2027-01-01")).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
  });

  it("repeats a month-end date on each month's last day when it's shorter, and back on the 31st after", () => {
    const card = { date: "2026-01-31", repeat: "monthly" as const };

    expect(dueDateOccurrences(card, "2026-01-01", "2026-05-31")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
    expect(dueDateOccurrences({ date: "2027-12-31", repeat: "monthly" }, "2028-02-01", "2028-03-31")).toEqual([
      "2028-02-29",
      "2028-03-31",
    ]);
  });

  it("repeats yearly, on Feb 28 in the years without a Feb 29", () => {
    const tax = { date: "2024-02-29", repeat: "yearly" as const };

    expect(dueDateOccurrences(tax, "2024-01-01", "2028-12-31")).toEqual([
      "2024-02-29",
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
  });

  it("never repeats before its first date", () => {
    expect(dueDateOccurrences({ date: "2026-12-15", repeat: "monthly" }, "2026-01-01", "2027-01-31")).toEqual([
      "2026-12-15",
      "2027-01-15",
    ]);
  });
});

describe("dueDateStatus", () => {
  const today = "2026-10-20";

  it("is Due Soon when the next date is within its Reminder lead time, today and exactly that many days away counting", () => {
    expect(dueDateStatus({ date: "2026-10-20", repeat: null, reminderDays: 3, paidDates: [] }, today)).toBe("due_soon");
    expect(dueDateStatus({ date: "2026-10-23", repeat: null, reminderDays: 3, paidDates: [] }, today)).toBe("due_soon");
    expect(dueDateStatus({ date: "2026-10-24", repeat: null, reminderDays: 3, paidDates: [] }, today)).toBeNull();
  });

  it("goes by the next date of a repeat, with its own lead time", () => {
    const rent = { date: "2026-01-27", repeat: "monthly" as const, paidDates: [] };

    expect(dueDateStatus({ ...rent, reminderDays: 7 }, today)).toBe("due_soon");
    expect(dueDateStatus({ ...rent, reminderDays: 6 }, today)).toBeNull();
  });

  it("has no status once no date is still to come", () => {
    expect(dueDateStatus({ date: "2026-10-19", repeat: null, reminderDays: 3, paidDates: [] }, today)).toBeNull();
  });

  it("gives each of a Due Date's dates its own status", () => {
    const rent = { date: "2026-01-21", repeat: "monthly" as const, reminderDays: 3, paidDates: [] };

    expect(dueDateOccurrenceStatus(rent, "2026-10-21", today)).toBe("due_soon");
    expect(dueDateOccurrenceStatus(rent, "2026-11-21", today)).toBeNull();
  });

  it("gives a date marked paid no status", () => {
    const rent = { date: "2026-01-21", repeat: "monthly" as const, reminderDays: 3, paidDates: ["2026-10-21"] };

    expect(dueDateOccurrenceStatus(rent, "2026-10-21", today)).toBeNull();
  });

  it("moves on from a next date marked paid to the next one not, Due Soon only within its lead time", () => {
    const card = { date: "2026-10-21", repeat: "monthly" as const, paidDates: ["2026-10-21"] };

    expect(dueDateStatus({ ...card, reminderDays: 3 }, today)).toBeNull();
    // Paid early: the next one, Nov 21, is 32 days away.
    expect(dueDateStatus({ ...card, reminderDays: 32 }, today)).toBe("due_soon");
    expect(dueDateStatus({ ...card, reminderDays: 32, paidDates: ["2026-10-21", "2026-11-21"] }, today)).toBeNull();
  });

  it("ignores paid marks on dates the Due Date doesn't fall on, or that have passed", () => {
    const rent = { date: "2026-01-21", repeat: "monthly" as const, reminderDays: 3 };

    expect(dueDateStatus({ ...rent, paidDates: ["2026-10-22", "2026-09-21"] }, today)).toBe("due_soon");
  });

  it("has no status once every date still to come is marked paid", () => {
    expect(dueDateStatus({ date: "2026-10-21", repeat: null, reminderDays: 90, paidDates: ["2026-10-21"] }, today)).toBeNull();
  });
});

describe("dueDateReminderSends", () => {
  // Now is 2026-10-20 06:00 in Denver (12:00 UTC). 08:00 in Denver is 14:00 UTC until 2026-11-01, 15:00 UTC after.
  const options = { now: new Date("2026-10-20T12:00:00Z"), timeZone: "America/Denver", sendTime: "08:00", sent: new Set<string>() };

  it("sends one Reminder for the next occurrence, its days before at the send time in the user's time zone", () => {
    const rent = { id: "rent", date: "2026-01-01", repeat: "monthly" as const, reminderDays: 3 };

    expect(dueDateReminderSends(rent, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-11-01", occurrence: "2026-11-01", sendAt: new Date("2026-10-29T14:00:00Z") },
    ]);
    expect(dueDateReminderSends({ ...rent, reminderDays: 0 }, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-11-01", occurrence: "2026-11-01", sendAt: new Date("2026-11-01T15:00:00Z") },
    ]);
  });

  it("sends now for an occurrence still to come whose time to remind has passed, and schedules the one after", () => {
    const card = { id: "card", date: "2026-09-21", repeat: "monthly" as const, reminderDays: 3 };

    expect(dueDateReminderSends(card, options)).toEqual([
      { deliveryKey: "due-date:card:2026-10-21", occurrence: "2026-10-21", sendAt: options.now },
      { deliveryKey: "due-date:card:2026-11-21", occurrence: "2026-11-21", sendAt: new Date("2026-11-18T15:00:00Z") },
    ]);
  });

  it("counts an occurrence today as still to come, and one yesterday as past", () => {
    const today = { id: "today", date: "2026-10-20", repeat: null, reminderDays: 3 };

    expect(dueDateReminderSends(today, options)).toEqual([
      { deliveryKey: "due-date:today:2026-10-20", occurrence: "2026-10-20", sendAt: options.now },
    ]);
    expect(dueDateReminderSends({ ...today, date: "2026-10-19" }, options)).toEqual([]);
  });

  it("passes over an occurrence already reminded of to schedule the one after", () => {
    const rent = { id: "rent", date: "2026-01-01", repeat: "monthly" as const, reminderDays: 3 };

    expect(dueDateReminderSends(rent, { ...options, sent: new Set(["due-date:rent:2026-11-01"]) })).toEqual([
      { deliveryKey: "due-date:rent:2026-12-01", occurrence: "2026-12-01", sendAt: new Date("2026-11-28T15:00:00Z") },
    ]);
  });

  it("schedules a Due Date first falling due more than a year ahead", () => {
    const deposit = { id: "deposit", date: "2028-06-01", repeat: null, reminderDays: 3 };

    expect(dueDateReminderSends(deposit, options)).toEqual([
      { deliveryKey: "due-date:deposit:2028-06-01", occurrence: "2028-06-01", sendAt: new Date("2028-05-29T14:00:00Z") },
    ]);
  });

  it("schedules a yearly Due Date's next year once this year's has passed", () => {
    const tax = { id: "tax", date: "2025-04-15", repeat: "yearly" as const, reminderDays: 7 };

    expect(dueDateReminderSends(tax, options)).toEqual([
      { deliveryKey: "due-date:tax:2027-04-15", occurrence: "2027-04-15", sendAt: new Date("2027-04-08T14:00:00Z") },
    ]);
  });
});

describe("dueDateReminder", () => {
  it("names the Due Date and when it's due, with its amount and Account when it has them", () => {
    expect(dueDateReminder({ title: "Rent", amountCents: 185_000, accountName: "Wells Fargo Joint" }, "2026-11-01")).toEqual({
      title: "Rent is due",
      body: "Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint",
    });
    expect(dueDateReminder({ title: "Property tax", amountCents: null, accountName: null }, "2027-04-15")).toEqual({
      title: "Property tax is due",
      body: "Due Apr 15, 2027",
    });
  });
});
