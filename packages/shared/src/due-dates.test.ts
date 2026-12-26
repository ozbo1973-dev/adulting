import { describe, expect, it } from "vitest";
import {
  dueDateAutopayReminder,
  dueDateAutopayReminderSends,
  dueDateOccurrenceStatus,
  dueDateOccurrences,
  dueDateOverdueDates,
  dueDateOverdueReminder,
  dueDateOverdueReminderSends,
  dueDateReminder,
  dueDateReminderKey,
  dueDateReminderSends,
  dueDateShownDates,
  dueDateStatus,
} from "./due-dates";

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
  // Tracked from today, so no date before it is Overdue.
  const tracked = { autopay: false, trackedSince: today };

  it("is Due Soon when the next date is within its Reminder lead time, today and exactly that many days away counting", () => {
    expect(dueDateStatus({ date: "2026-10-20", repeat: null, reminderDays: 3, ...tracked, paidDates: [] }, today)).toBe(
      "due_soon",
    );
    expect(dueDateStatus({ date: "2026-10-23", repeat: null, reminderDays: 3, ...tracked, paidDates: [] }, today)).toBe(
      "due_soon",
    );
    expect(
      dueDateStatus({ date: "2026-10-24", repeat: null, reminderDays: 3, ...tracked, paidDates: [] }, today),
    ).toBeNull();
  });

  it("goes by the next date of a repeat, with its own lead time", () => {
    const rent = { date: "2026-01-27", repeat: "monthly" as const, ...tracked, paidDates: [] };

    expect(dueDateStatus({ ...rent, reminderDays: 7 }, today)).toBe("due_soon");
    expect(dueDateStatus({ ...rent, reminderDays: 6 }, today)).toBeNull();
  });

  it("has no status once no date is still to come", () => {
    expect(
      dueDateStatus({ date: "2026-10-19", repeat: null, reminderDays: 3, ...tracked, paidDates: [] }, today),
    ).toBeNull();
  });

  it("gives each of a Due Date's dates its own status", () => {
    const rent = { date: "2026-01-21", repeat: "monthly" as const, reminderDays: 3, ...tracked, paidDates: [] };

    expect(dueDateOccurrenceStatus(rent, "2026-10-21", today)).toBe("due_soon");
    expect(dueDateOccurrenceStatus(rent, "2026-11-21", today)).toBeNull();
  });

  it("gives a date marked paid no status", () => {
    const rent = {
      date: "2026-01-21",
      repeat: "monthly" as const,
      reminderDays: 3,
      ...tracked,
      paidDates: ["2026-10-21"],
    };

    expect(dueDateOccurrenceStatus(rent, "2026-10-21", today)).toBeNull();
  });

  it("moves on from a next date marked paid to the next one not, Due Soon only within its lead time", () => {
    const card = { date: "2026-10-21", repeat: "monthly" as const, ...tracked, paidDates: ["2026-10-21"] };

    expect(dueDateStatus({ ...card, reminderDays: 3 }, today)).toBeNull();
    // Paid early: the next one, Nov 21, is 32 days away.
    expect(dueDateStatus({ ...card, reminderDays: 32 }, today)).toBe("due_soon");
    expect(dueDateStatus({ ...card, reminderDays: 32, paidDates: ["2026-10-21", "2026-11-21"] }, today)).toBeNull();
  });

  it("ignores paid marks on dates the Due Date doesn't fall on, or that have passed", () => {
    const rent = { date: "2026-01-21", repeat: "monthly" as const, reminderDays: 3, ...tracked };

    expect(dueDateStatus({ ...rent, paidDates: ["2026-10-22", "2026-09-21"] }, today)).toBe("due_soon");
  });

  it("has no status once every date still to come is marked paid", () => {
    expect(
      dueDateStatus(
        { date: "2026-10-21", repeat: null, reminderDays: 90, ...tracked, paidDates: ["2026-10-21"] },
        today,
      ),
    ).toBeNull();
  });
});

describe("Overdue Due Dates", () => {
  const today = "2026-10-20";
  /** Rent on the 1st, tracked since Aug 15, so Sep 1 and Oct 1 have passed since then. */
  const rent = {
    date: "2026-01-01",
    repeat: "monthly" as const,
    reminderDays: 3,
    autopay: false,
    trackedSince: "2026-08-15",
    paidDates: [] as string[],
  };

  it("lists each date since it was tracked that has passed unpaid, earliest first, and is then Overdue", () => {
    expect(dueDateOverdueDates(rent, today)).toEqual(["2026-09-01", "2026-10-01"]);
    expect(dueDateStatus(rent, today)).toBe("overdue");
    expect(dueDateOccurrenceStatus(rent, "2026-09-01", today)).toBe("overdue");
  });

  it("counts a date on the day it was tracked from, and none before it", () => {
    expect(dueDateOverdueDates({ ...rent, trackedSince: "2026-09-01" }, today)).toEqual(["2026-09-01", "2026-10-01"]);
    expect(dueDateOverdueDates({ ...rent, trackedSince: "2026-09-02" }, today)).toEqual(["2026-10-01"]);
    expect(dueDateOccurrenceStatus({ ...rent, trackedSince: "2026-09-02" }, "2026-09-01", today)).toBeNull();
  });

  it("isn't Overdue on its date itself, only once it has passed", () => {
    const water = { ...rent, date: "2026-10-20", repeat: null, trackedSince: "2026-10-01" };

    expect(dueDateOverdueDates(water, today)).toEqual([]);
    expect(dueDateStatus(water, today)).toBe("due_soon");
    expect(dueDateOverdueDates(water, "2026-10-21")).toEqual(["2026-10-20"]);
    expect(dueDateStatus(water, "2026-10-21")).toBe("overdue");
  });

  it("drops a date once it's marked paid, and isn't Overdue once none are left", () => {
    expect(dueDateOverdueDates({ ...rent, paidDates: ["2026-09-01"] }, today)).toEqual(["2026-10-01"]);
    expect(dueDateStatus({ ...rent, paidDates: ["2026-09-01", "2026-10-01"] }, today)).toBeNull();
    expect(dueDateOccurrenceStatus({ ...rent, paidDates: ["2026-09-01"] }, "2026-09-01", today)).toBeNull();
  });

  it("is never Overdue with Autopay, though it's still Due Soon", () => {
    const autopay = { ...rent, autopay: true };

    expect(dueDateOverdueDates(autopay, today)).toEqual([]);
    expect(dueDateStatus(autopay, today)).toBeNull();
    expect(dueDateOccurrenceStatus(autopay, "2026-10-01", today)).toBeNull();
    expect(dueDateStatus(autopay, "2026-10-30")).toBe("due_soon");
  });

  it("is Overdue rather than Due Soon when its next date is Due Soon too", () => {
    expect(dueDateStatus(rent, "2026-10-30")).toBe("overdue");
    // The next date itself is still Due Soon.
    expect(dueDateOccurrenceStatus(rent, "2026-11-01", "2026-10-30")).toBe("due_soon");
  });

  it("gives a date the Due Date doesn't fall on no status", () => {
    expect(dueDateOccurrenceStatus(rent, "2026-09-02", today)).toBeNull();
  });

  it("counts a one-time Due Date that has passed unpaid", () => {
    const tax = { ...rent, date: "2026-09-15", repeat: null };

    expect(dueDateOverdueDates(tax, today)).toEqual(["2026-09-15"]);
    expect(dueDateStatus(tax, today)).toBe("overdue");
  });
});

describe("dueDateShownDates", () => {
  const today = "2026-10-20";
  /** Rent on the 1st, tracked since Aug 15, so Sep 1 and Oct 1 have passed since then. */
  const rent = {
    date: "2026-01-01",
    repeat: "monthly" as const,
    reminderDays: 3,
    autopay: false,
    trackedSince: "2026-08-15",
    paidDates: [] as string[],
  };

  it("shows each Overdue date, then the next date", () => {
    expect(dueDateShownDates(rent, today)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
  });

  it("shows the latest date passed once it's paid, so it can be undone", () => {
    expect(dueDateShownDates({ ...rent, paidDates: ["2026-09-01", "2026-10-01"] }, today)).toEqual([
      "2026-10-01",
      "2026-11-01",
    ]);
  });

  it("shows the latest date passed when it can't be Overdue, so it can still be marked paid", () => {
    expect(dueDateShownDates({ ...rent, autopay: true }, today)).toEqual(["2026-10-01", "2026-11-01"]);
    expect(dueDateShownDates({ ...rent, trackedSince: today }, today)).toEqual(["2026-10-01", "2026-11-01"]);
  });

  it("shows each date paid early up to the next one not paid", () => {
    expect(dueDateShownDates({ ...rent, autopay: true, paidDates: ["2026-11-01", "2026-12-01"] }, today)).toEqual([
      "2026-10-01",
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
    ]);
  });

  it("shows today's date as the next one", () => {
    expect(dueDateShownDates({ ...rent, autopay: true }, "2026-11-01")).toEqual(["2026-10-01", "2026-11-01"]);
  });

  it("shows a one-time Due Date's one date, before and after it passes", () => {
    const tax = { ...rent, date: "2024-09-15", repeat: null, trackedSince: "2024-09-01" };

    expect(dueDateShownDates(tax, "2024-09-01")).toEqual(["2024-09-15"]);
    expect(dueDateShownDates(tax, today)).toEqual(["2024-09-15"]);
    expect(dueDateShownDates({ ...tax, paidDates: ["2024-09-15"] }, today)).toEqual(["2024-09-15"]);
  });
});

describe("dueDateReminderSends", () => {
  // Now is 2026-10-20 06:00 in Denver (12:00 UTC). 08:00 in Denver is 14:00 UTC until 2026-11-01, 15:00 UTC after.
  const options = {
    now: new Date("2026-10-20T12:00:00Z"),
    timeZone: "America/Denver",
    sendTime: "08:00",
    sent: new Set<string>(),
  };

  it("sends one Reminder for the next occurrence, its days before at the send time in the user's time zone", () => {
    const rent = {
      id: "rent",
      date: "2026-01-01",
      repeat: "monthly" as const,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(rent, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-11-01", occurrence: "2026-11-01", sendAt: new Date("2026-10-29T14:00:00Z") },
    ]);
    expect(dueDateReminderSends({ ...rent, reminderDays: 0 }, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-11-01", occurrence: "2026-11-01", sendAt: new Date("2026-11-01T15:00:00Z") },
    ]);
  });

  it("sends now for an occurrence still to come whose time to remind has passed, and schedules the one after", () => {
    const card = {
      id: "card",
      date: "2026-09-21",
      repeat: "monthly" as const,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(card, options)).toEqual([
      { deliveryKey: "due-date:card:2026-10-21", occurrence: "2026-10-21", sendAt: options.now },
      { deliveryKey: "due-date:card:2026-11-21", occurrence: "2026-11-21", sendAt: new Date("2026-11-18T15:00:00Z") },
    ]);
  });

  it("counts an occurrence today as still to come, and one yesterday as past", () => {
    const today = {
      id: "today",
      date: "2026-10-20",
      repeat: null,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(today, options)).toEqual([
      { deliveryKey: "due-date:today:2026-10-20", occurrence: "2026-10-20", sendAt: options.now },
    ]);
    expect(dueDateReminderSends({ ...today, date: "2026-10-19" }, options)).toEqual([]);
  });

  it("passes over an occurrence already reminded of to schedule the one after", () => {
    const rent = {
      id: "rent",
      date: "2026-01-01",
      repeat: "monthly" as const,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(rent, { ...options, sent: new Set(["due-date:rent:2026-11-01"]) })).toEqual([
      { deliveryKey: "due-date:rent:2026-12-01", occurrence: "2026-12-01", sendAt: new Date("2026-11-28T15:00:00Z") },
    ]);
  });

  it("passes over a date marked paid to schedule the one after", () => {
    const rent = {
      id: "rent",
      date: "2026-01-01",
      repeat: "monthly" as const,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends({ ...rent, paidDates: ["2026-11-01"] }, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-12-01", occurrence: "2026-12-01", sendAt: new Date("2026-11-28T15:00:00Z") },
    ]);
  });

  it("leaves out sends due by `dueAfter`, even one that would be caught up on now", () => {
    const rent = {
      id: "rent",
      date: "2026-10-21",
      repeat: null,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(rent, { ...options, dueAfter: new Date("2026-10-19T00:00:00Z") })).toEqual([]);
    expect(dueDateReminderSends(rent, { ...options, dueAfter: new Date("2026-10-17T00:00:00Z") })).toEqual([
      { deliveryKey: "due-date:rent:2026-10-21", occurrence: "2026-10-21", sendAt: options.now },
    ]);
  });

  it("schedules a Due Date first falling due more than a year ahead", () => {
    const deposit = {
      id: "deposit",
      date: "2028-06-01",
      repeat: null,
      reminderDays: 3,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(deposit, options)).toEqual([
      {
        deliveryKey: "due-date:deposit:2028-06-01",
        occurrence: "2028-06-01",
        sendAt: new Date("2028-05-29T14:00:00Z"),
      },
    ]);
  });

  it("sends none for an Autopay Due Date with no lead time, as its Reminder on the date says it all", () => {
    const rent = {
      id: "rent",
      date: "2026-01-01",
      repeat: "monthly" as const,
      reminderDays: 0,
      autopay: true,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(rent, options)).toEqual([]);
    expect(dueDateReminderSends({ ...rent, reminderDays: 1 }, options)).toEqual([
      { deliveryKey: "due-date:rent:2026-11-01", occurrence: "2026-11-01", sendAt: new Date("2026-10-31T14:00:00Z") },
    ]);
  });

  it("schedules a yearly Due Date's next year once this year's has passed", () => {
    const tax = {
      id: "tax",
      date: "2025-04-15",
      repeat: "yearly" as const,
      reminderDays: 7,
      autopay: false,
      paidDates: [] as string[],
    };

    expect(dueDateReminderSends(tax, options)).toEqual([
      { deliveryKey: "due-date:tax:2027-04-15", occurrence: "2027-04-15", sendAt: new Date("2027-04-08T14:00:00Z") },
    ]);
  });
});

describe("dueDateReminder", () => {
  it("names the Due Date and when it's due, with its amount and Account when it has them", () => {
    expect(
      dueDateReminder({ title: "Rent", amountCents: 185_000, accountName: "Wells Fargo Joint" }, "2026-11-01"),
    ).toEqual({
      title: "Rent is due",
      body: "Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint",
    });
    expect(dueDateReminder({ title: "Property tax", amountCents: null, accountName: null }, "2027-04-15")).toEqual({
      title: "Property tax is due",
      body: "Due Apr 15, 2027",
    });
  });
});

describe("dueDateOverdueReminderSends", () => {
  // Now is 2026-10-20 06:00 in Denver (12:00 UTC). 08:00 in Denver is 14:00 UTC until 2026-11-01, 15:00 UTC after.
  const options = {
    now: new Date("2026-10-20T12:00:00Z"),
    timeZone: "America/Denver",
    sendTime: "08:00",
    sent: new Set<string>(),
  };
  const rent = {
    id: "rent",
    date: "2026-01-01",
    repeat: "monthly" as const,
    reminderDays: 3,
    paidDates: [],
    autopay: false,
    trackedSince: "2026-10-20",
  };

  it("sends one Overdue Reminder the day after the next date, at the send time in the user's time zone", () => {
    expect(dueDateOverdueReminderSends(rent, options)).toEqual([
      {
        deliveryKey: "due-date-overdue:rent:2026-11-01",
        occurrence: "2026-11-01",
        sendAt: new Date("2026-11-02T15:00:00Z"),
      },
    ]);
  });

  it("sends one for yesterday's unpaid date later today, and catches up one whose time has passed", () => {
    const bill = { ...rent, id: "bill", date: "2026-09-19", trackedSince: "2026-09-01" };

    expect(dueDateOverdueReminderSends(bill, options)).toEqual([
      { deliveryKey: "due-date-overdue:bill:2026-09-19", occurrence: "2026-09-19", sendAt: options.now },
      {
        deliveryKey: "due-date-overdue:bill:2026-10-19",
        occurrence: "2026-10-19",
        sendAt: new Date("2026-10-20T14:00:00Z"),
      },
    ]);
  });

  it("passes over dates marked paid or already reminded of, to schedule the one after", () => {
    expect(dueDateOverdueReminderSends({ ...rent, paidDates: ["2026-11-01"] }, options)).toEqual([
      {
        deliveryKey: "due-date-overdue:rent:2026-12-01",
        occurrence: "2026-12-01",
        sendAt: new Date("2026-12-02T15:00:00Z"),
      },
    ]);
    expect(
      dueDateOverdueReminderSends(rent, { ...options, sent: new Set(["due-date-overdue:rent:2026-11-01"]) }),
    ).toEqual([
      {
        deliveryKey: "due-date-overdue:rent:2026-12-01",
        occurrence: "2026-12-01",
        sendAt: new Date("2026-12-02T15:00:00Z"),
      },
    ]);
  });

  it("sends none with Autopay, nor for dates before it's tracked from", () => {
    expect(dueDateOverdueReminderSends({ ...rent, autopay: true }, options)).toEqual([]);
    const old = { ...rent, id: "old", date: "2026-10-10", repeat: null, trackedSince: "2026-10-15" };
    expect(dueDateOverdueReminderSends(old, options)).toEqual([]);
  });

  it("sends none once a one-time Due Date's date has been reminded of", () => {
    const once = { ...rent, id: "once", date: "2026-10-25", repeat: null };
    expect(
      dueDateOverdueReminderSends(once, { ...options, sent: new Set(["due-date-overdue:once:2026-10-25"]) }),
    ).toEqual([]);
  });
});

describe("dueDateAutopayReminderSends", () => {
  // Now is 2026-10-20 06:00 in Denver (12:00 UTC). 08:00 in Denver is 14:00 UTC until 2026-11-01, 15:00 UTC after.
  const options = {
    now: new Date("2026-10-20T12:00:00Z"),
    timeZone: "America/Denver",
    sendTime: "08:00",
    sent: new Set<string>(),
  };
  const rent = {
    id: "rent",
    date: "2026-01-01",
    repeat: "monthly" as const,
    reminderDays: 3,
    paidDates: [],
    autopay: true,
    trackedSince: "2026-01-01",
  };

  it("sends one Reminder on the next date of an Autopay Due Date, at the send time in the user's time zone", () => {
    expect(dueDateAutopayReminderSends(rent, options)).toEqual([
      {
        deliveryKey: "due-date-autopay:rent:2026-11-01",
        occurrence: "2026-11-01",
        sendAt: new Date("2026-11-01T15:00:00Z"),
      },
    ]);
  });

  it("sends none without Autopay", () => {
    expect(dueDateAutopayReminderSends({ ...rent, autopay: false }, options)).toEqual([]);
  });

  it("sends today's later today, and catches up one whose time has passed today", () => {
    const today = { ...rent, id: "today", date: "2026-10-20", repeat: null };

    expect(dueDateAutopayReminderSends(today, options)).toEqual([
      {
        deliveryKey: "due-date-autopay:today:2026-10-20",
        occurrence: "2026-10-20",
        sendAt: new Date("2026-10-20T14:00:00Z"),
      },
    ]);
    const late = { ...options, now: new Date("2026-10-20T20:00:00Z") };
    expect(dueDateAutopayReminderSends(today, late)).toEqual([
      { deliveryKey: "due-date-autopay:today:2026-10-20", occurrence: "2026-10-20", sendAt: late.now },
    ]);
    expect(dueDateAutopayReminderSends({ ...today, date: "2026-10-19" }, options)).toEqual([]);
  });

  it("passes over dates marked paid or already reminded of, to schedule the one after", () => {
    expect(dueDateAutopayReminderSends({ ...rent, paidDates: ["2026-11-01"] }, options)).toEqual([
      {
        deliveryKey: "due-date-autopay:rent:2026-12-01",
        occurrence: "2026-12-01",
        sendAt: new Date("2026-12-01T15:00:00Z"),
      },
    ]);
    expect(
      dueDateAutopayReminderSends(rent, { ...options, sent: new Set(["due-date-autopay:rent:2026-11-01"]) }),
    ).toEqual([
      {
        deliveryKey: "due-date-autopay:rent:2026-12-01",
        occurrence: "2026-12-01",
        sendAt: new Date("2026-12-01T15:00:00Z"),
      },
    ]);
  });
});

describe("dueDateAutopayReminder", () => {
  it("says the Due Date was paid automatically today and asks for it to be marked paid, naming the date", () => {
    expect(
      dueDateAutopayReminder({ title: "Rent", amountCents: 185_000, accountName: "Wells Fargo Joint" }, "2026-11-01"),
    ).toEqual({
      title: "Rent was paid automatically today",
      body: "Mark it paid so its Transaction can be recorded · Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint",
    });
    expect(
      dueDateAutopayReminder({ title: "Property tax", amountCents: null, accountName: null }, "2027-04-15"),
    ).toEqual({
      title: "Property tax was paid automatically today",
      body: "Mark it paid so its Transaction can be recorded · Due Apr 15, 2027",
    });
  });
});

describe("dueDateReminderKey", () => {
  it("tells the date a Reminder is about, and which of its Reminders it is, from its delivery key", () => {
    expect(dueDateReminderKey("due-date:rent:2026-11-01")).toEqual({ occurrence: "2026-11-01", kind: "before" });
    expect(dueDateReminderKey("due-date-overdue:rent:2026-11-01")).toEqual({
      occurrence: "2026-11-01",
      kind: "overdue",
    });
    expect(dueDateReminderKey("due-date-autopay:rent:2026-11-01")).toEqual({
      occurrence: "2026-11-01",
      kind: "autopay",
    });
    expect(dueDateReminderKey("appointment:abc:2026-11-01")).toBeUndefined();
  });
});

describe("dueDateOverdueReminder", () => {
  it("says the Due Date is overdue, naming the date, with its amount and Account when it has them", () => {
    expect(
      dueDateOverdueReminder({ title: "Rent", amountCents: 185_000, accountName: "Wells Fargo Joint" }, "2026-11-01"),
    ).toEqual({
      title: "Rent is overdue",
      body: "Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint",
    });
    expect(
      dueDateOverdueReminder({ title: "Property tax", amountCents: null, accountName: null }, "2027-04-15"),
    ).toEqual({
      title: "Property tax is overdue",
      body: "Due Apr 15, 2027",
    });
  });
});
