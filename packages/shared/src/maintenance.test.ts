import { describe, expect, it } from "vitest";
import {
  DEFAULT_DUE_SOON_WINDOW,
  completeMaintenance,
  dueStatus,
  nextDue,
  type MaintenanceSchedule,
} from "./maintenance";

const fromCompletion: MaintenanceSchedule = {
  repeat: "from_completion",
  intervalMonths: null,
  intervalMiles: null,
  lastDoneDate: null,
  lastDoneMileage: null,
  dueDate: null,
  dueMileage: null,
};

describe("next due, repeating from completion", () => {
  it("is the last service date and mileage plus each interval", () => {
    const oilChange = {
      ...fromCompletion,
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-04-10",
      lastDoneMileage: 41_200,
    };

    expect(nextDue(oilChange)).toEqual({ date: "2026-10-10", mileage: 46_200, overridden: false });
  });

  it("lands on the month's last day when the month is shorter", () => {
    const item = { ...fromCompletion, intervalMonths: 1, lastDoneDate: "2028-01-31" };

    expect(nextDue(item)).toEqual({ date: "2028-02-29", mileage: null, overridden: false });
  });

  it("has only the due point its one interval gives", () => {
    const tireRotation = {
      ...fromCompletion,
      intervalMiles: 7_500,
      lastDoneDate: "2026-04-10",
      lastDoneMileage: 41_200,
    };

    expect(nextDue(tireRotation)).toEqual({ date: null, mileage: 48_700, overridden: false });
  });

  it("has no due point before it's first done, unless one is set", () => {
    expect(nextDue({ ...fromCompletion, intervalMonths: 6, intervalMiles: 5_000 })).toEqual({
      date: null,
      mileage: null,
      overridden: false,
    });
  });

  it("takes a due date set directly over the calculated one, keeping the calculated mileage", () => {
    const oilChange = {
      ...fromCompletion,
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-04-10",
      lastDoneMileage: 41_200,
      dueDate: "2026-12-01",
    };

    expect(nextDue(oilChange)).toEqual({ date: "2026-12-01", mileage: 46_200, overridden: true });
  });

  it("takes a due mileage set directly over the calculated one, keeping the calculated date", () => {
    const oilChange = {
      ...fromCompletion,
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-04-10",
      lastDoneMileage: 41_200,
      dueMileage: 45_000,
    };

    expect(nextDue(oilChange)).toEqual({ date: "2026-10-10", mileage: 45_000, overridden: true });
  });
});

describe("next due, repeating on a fixed date", () => {
  const registration: MaintenanceSchedule = {
    ...fromCompletion,
    repeat: "fixed_date",
    intervalMonths: 12,
    dueDate: "2027-03-31",
  };

  it("is the date it falls due, however early or late it was last done", () => {
    expect(nextDue({ ...registration, lastDoneDate: "2026-02-01", lastDoneMileage: 40_000 })).toEqual({
      date: "2027-03-31",
      mileage: null,
      overridden: false,
    });
  });
});

describe("next due, one-time", () => {
  const recall: MaintenanceSchedule = {
    ...fromCompletion,
    repeat: "one_time",
    dueDate: "2026-11-15",
    dueMileage: 45_000,
  };

  it("is its single due point", () => {
    expect(nextDue(recall)).toEqual({ date: "2026-11-15", mileage: 45_000, overridden: false });
  });

  it("is nothing once it's done", () => {
    expect(nextDue({ ...recall, lastDoneDate: "2026-10-01", lastDoneMileage: 43_000 })).toBeUndefined();
  });
});

describe("due status", () => {
  const today = "2026-10-20";
  const window = DEFAULT_DUE_SOON_WINDOW;
  const byDate = (date: string) => ({ date, mileage: null, overridden: false });
  const byMileage = (mileage: number) => ({ date: null, mileage, overridden: false });

  it("has a default window of 30 days or 500 miles", () => {
    expect(DEFAULT_DUE_SOON_WINDOW).toEqual({ days: 30, miles: 500 });
  });

  it("is Due Soon from 30 days before the due date, through the due date itself", () => {
    expect(dueStatus(byDate("2026-11-20"), { today, mileage: null, window })).toBe("not_due");
    expect(dueStatus(byDate("2026-11-19"), { today, mileage: null, window })).toBe("due_soon");
    expect(dueStatus(byDate("2026-10-20"), { today, mileage: null, window })).toBe("due_soon");
  });

  it("is Overdue the day after the due date", () => {
    expect(dueStatus(byDate("2026-10-19"), { today, mileage: null, window })).toBe("overdue");
  });

  it("is Due Soon from 500 miles before the due mileage, through the due mileage itself", () => {
    expect(dueStatus(byMileage(45_501), { today, mileage: 45_000, window })).toBe("not_due");
    expect(dueStatus(byMileage(45_500), { today, mileage: 45_000, window })).toBe("due_soon");
    expect(dueStatus(byMileage(45_000), { today, mileage: 45_000, window })).toBe("due_soon");
  });

  it("is Overdue once the latest reading passes the due mileage", () => {
    expect(dueStatus(byMileage(45_000), { today, mileage: 45_001, window })).toBe("overdue");
  });

  it("follows the user's own window", () => {
    const narrow = { days: 7, miles: 100 };

    expect(dueStatus(byDate("2026-10-28"), { today, mileage: null, window: narrow })).toBe("not_due");
    expect(dueStatus(byDate("2026-10-27"), { today, mileage: null, window: narrow })).toBe("due_soon");
    expect(dueStatus(byMileage(45_101), { today, mileage: 45_000, window: narrow })).toBe("not_due");
    expect(dueStatus(byMileage(45_100), { today, mileage: 45_000, window: narrow })).toBe("due_soon");
  });

  describe("with both a due date and a due mileage, goes by whichever is reached first", () => {
    it("is Overdue on mileage while the date is months away", () => {
      const next = { date: "2027-04-01", mileage: 45_000, overridden: false };

      expect(dueStatus(next, { today, mileage: 45_300, window })).toBe("overdue");
    });

    it("is Overdue on date while the mileage is far off", () => {
      const next = { date: "2026-10-01", mileage: 60_000, overridden: false };

      expect(dueStatus(next, { today, mileage: 45_000, window })).toBe("overdue");
    });

    it("is Due Soon on date while the mileage is far off", () => {
      const next = { date: "2026-11-01", mileage: 60_000, overridden: false };

      expect(dueStatus(next, { today, mileage: 45_000, window })).toBe("due_soon");
    });

    it("is Overdue when one limit has passed and the other is only Due Soon", () => {
      const next = { date: "2026-11-01", mileage: 45_000, overridden: false };

      expect(dueStatus(next, { today, mileage: 45_100, window })).toBe("overdue");
    });

    it("is not due while both are outside the window", () => {
      const next = { date: "2027-04-01", mileage: 60_000, overridden: false };

      expect(dueStatus(next, { today, mileage: 45_000, window })).toBe("not_due");
    });
  });

  it("goes by date alone while the Vehicle has no mileage reading", () => {
    const next = { date: "2027-04-01", mileage: 45_000, overridden: false };

    expect(dueStatus(next, { today, mileage: null, window })).toBe("not_due");
  });

  it("is unscheduled with no due point", () => {
    expect(dueStatus({ date: null, mileage: null, overridden: false }, { today, mileage: 45_000, window })).toBe(
      "unscheduled",
    );
  });

  it("is done once a one-time item is done", () => {
    expect(dueStatus(undefined, { today, mileage: 45_000, window })).toBe("done");
  });
});

describe("completing an item", () => {
  const done = { date: "2026-10-12", mileage: 43_500 };

  it("repeats from the completion, clearing a due point set directly", () => {
    const oilChange = {
      ...fromCompletion,
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-04-10",
      lastDoneMileage: 38_400,
      dueDate: "2026-12-01",
    };

    const completed = { ...oilChange, ...completeMaintenance(oilChange, done) };

    expect(completed).toMatchObject({
      lastDoneDate: "2026-10-12",
      lastDoneMileage: 43_500,
      dueDate: null,
      dueMileage: null,
    });
    expect(nextDue(completed)).toEqual({ date: "2027-04-12", mileage: 48_500, overridden: false });
  });

  it("moves a fixed date on by its interval from the date it fell due, however early or late it's done", () => {
    const registration = {
      ...fromCompletion,
      repeat: "fixed_date" as const,
      intervalMonths: 12,
      dueDate: "2026-09-30",
    };

    const completed = { ...registration, ...completeMaintenance(registration, done) };

    expect(completed).toMatchObject({ lastDoneDate: "2026-10-12", lastDoneMileage: 43_500 });
    expect(nextDue(completed)).toEqual({ date: "2027-09-30", mileage: null, overridden: false });
  });

  it("marks a one-time item done", () => {
    const recall = { ...fromCompletion, repeat: "one_time" as const, dueDate: "2026-11-01" };

    const completed = { ...recall, ...completeMaintenance(recall, done) };

    expect(nextDue(completed)).toBeUndefined();
    expect(
      dueStatus(nextDue(completed), { today: "2026-10-20", mileage: 43_500, window: DEFAULT_DUE_SOON_WINDOW }),
    ).toBe("done");
  });

  it("changes nothing when it was done earlier than its last completion, as when logging old history", () => {
    const oilChange = { ...fromCompletion, intervalMonths: 6, lastDoneDate: "2026-10-15", lastDoneMileage: 43_600 };

    expect(completeMaintenance(oilChange, done)).toBeUndefined();
  });

  it("leaves a fixed date as it is for a completion from an earlier period, as when logging the renewal it came from", () => {
    // Renewed on 2025-10-12, which set the 2026-09-30 expiry it's still due on.
    const registration = {
      ...fromCompletion,
      repeat: "fixed_date" as const,
      intervalMonths: 12,
      dueDate: "2026-09-30",
    };

    expect(completeMaintenance(registration, { date: "2025-09-30", mileage: 31_000 })).toBeUndefined();
    expect(completeMaintenance(registration, { date: "2025-10-12", mileage: 31_200 })).toMatchObject({
      dueDate: "2027-09-30",
    });
  });

  it("moves a fixed date on once for completions on the same day", () => {
    const registration = {
      ...fromCompletion,
      repeat: "fixed_date" as const,
      intervalMonths: 12,
      dueDate: "2026-09-30",
    };
    const renewed = { ...registration, ...completeMaintenance(registration, done) };

    expect(completeMaintenance(renewed, done)).toBeUndefined();
  });

  it("counts a completion on the same day as the last one", () => {
    const oilChange = { ...fromCompletion, intervalMonths: 6, lastDoneDate: "2026-10-12", lastDoneMileage: 43_400 };

    expect(completeMaintenance(oilChange, done)).toMatchObject({ lastDoneMileage: 43_500 });
  });
});
