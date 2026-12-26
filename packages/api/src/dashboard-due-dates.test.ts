import { describe, expect, it } from "vitest";
import { dashboardDueDates } from "./dashboard-due-dates";
import type { DueDate, DueDateOnDate } from "./due-dates";

function onDate(date: string, paid: boolean, status: DueDateOnDate["status"]): DueDateOnDate {
  const prefill = {
    date,
    amountCents: null,
    description: "",
    categoryId: null,
    accountId: null,
    liabilityAccountId: null,
  };
  return { date, paid, status, linkedTransaction: null, prefill };
}

function dueDate(fields: Partial<DueDate> & Pick<DueDate, "id">): DueDate {
  return {
    title: fields.id,
    date: "2026-09-01",
    repeat: "monthly",
    amountCents: null,
    account: null,
    category: null,
    reminderDays: 3,
    autopay: false,
    nextDate: "2026-11-01",
    overdueDates: [],
    status: null,
    dates: [],
    ...fields,
  };
}

describe("dashboardDueDates", () => {
  it("lists only the Overdue and Due Soon, the Overdue first, each group by its earliest date", () => {
    const listed = dashboardDueDates([
      dueDate({
        id: "soon-later",
        status: "due_soon",
        nextDate: "2026-10-23",
        dates: [onDate("2026-10-23", false, "due_soon")],
      }),
      dueDate({ id: "neither", nextDate: "2026-11-15" }),
      dueDate({ id: "overdue-later", status: "overdue", overdueDates: ["2026-10-10"], nextDate: "2026-11-10" }),
      dueDate({
        id: "soon-earlier",
        status: "due_soon",
        nextDate: "2026-10-21",
        dates: [onDate("2026-10-21", false, "due_soon")],
      }),
      dueDate({
        id: "overdue-earlier",
        status: "overdue",
        overdueDates: ["2026-08-05", "2026-09-05"],
        nextDate: "2026-11-05",
      }),
    ]);

    expect(listed.map((row) => row.id)).toEqual(["overdue-earlier", "overdue-later", "soon-earlier", "soon-later"]);
  });

  it("shows an Overdue one's earliest Overdue date and how many more, and a Due Soon one's date due soon", () => {
    const listed = dashboardDueDates([
      dueDate({
        id: "water",
        title: "Water bill",
        amountCents: 6_800,
        status: "overdue",
        overdueDates: ["2026-08-10", "2026-09-10"],
        nextDate: "2026-11-10",
      }),
      // Its next date is paid early; the one after is Due Soon.
      dueDate({
        id: "card",
        title: "Card payment",
        repeat: null,
        autopay: true,
        reminderDays: 30,
        status: "due_soon",
        nextDate: "2026-10-22",
        dates: [onDate("2026-10-22", true, null), onDate("2026-11-05", false, "due_soon")],
      }),
    ]);

    expect(listed).toEqual([
      {
        id: "water",
        title: "Water bill",
        amountCents: 6_800,
        autopay: false,
        status: "overdue",
        date: "2026-08-10",
        moreDates: 1,
      },
      {
        id: "card",
        title: "Card payment",
        amountCents: null,
        autopay: true,
        status: "due_soon",
        date: "2026-11-05",
        moreDates: 0,
      },
    ]);
  });

  it("keeps the order given for those on the same date", () => {
    const soon = (id: string) =>
      dueDate({ id, status: "due_soon", nextDate: "2026-10-22", dates: [onDate("2026-10-22", false, "due_soon")] });

    expect(dashboardDueDates([soon("first"), soon("second"), soon("third")]).map((row) => row.id)).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("is empty when none are Due Soon or Overdue", () => {
    expect(dashboardDueDates([dueDate({ id: "neither" })])).toEqual([]);
  });
});
