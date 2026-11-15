import { describe, expect, it } from "vitest";
import { budgetPlanText, dueDateLine, lineChartText } from "./dashboard-text";

describe("lineChartText", () => {
  it("describes a line by its first and last months and amounts, in whole dollars", () => {
    const series = [
      { month: "2026-06", cents: 4_120_000 },
      { month: "2026-08", cents: 3_900_000 },
      { month: "2026-11", cents: 4_890_060 },
    ];

    expect(lineChartText("Net worth", series)).toBe("Net worth, June to November: $41,200 to $48,901");
  });

  it("names the years when the line crosses one", () => {
    const series = [
      { month: "2025-12", cents: -150_000 },
      { month: "2026-11", cents: 200_000 },
    ];

    expect(lineChartText("Net worth", series)).toBe("Net worth, December 2025 to November 2026: -$1,500 to $2,000");
  });

  it("describes a single point by its one month and amount", () => {
    expect(lineChartText("Net worth", [{ month: "2026-11", cents: 4_890_000 }])).toBe("Net worth, November: $48,900");
  });

  it("is empty for a line with no months", () => {
    expect(lineChartText("Net worth", [])).toBe("");
  });
});

describe("dueDateLine", () => {
  it("gives an Overdue Due Date its earliest Overdue date, and how many more", () => {
    const overdue = { status: "overdue", date: "2026-08-05", autopay: false } as const;

    expect(dueDateLine({ ...overdue, moreDates: 0 })).toBe("Was due Aug 5, 2026");
    expect(dueDateLine({ ...overdue, moreDates: 1 })).toBe("Was due Aug 5, 2026 and 1 more date");
    expect(dueDateLine({ ...overdue, moreDates: 3 })).toBe("Was due Aug 5, 2026 and 3 more dates");
  });

  it("gives a Due Soon Due Date the date it's due, and says when it has Autopay", () => {
    const soon = { status: "due_soon", date: "2026-10-22", moreDates: 0 } as const;

    expect(dueDateLine({ ...soon, autopay: false })).toBe("Due Oct 22, 2026");
    expect(dueDateLine({ ...soon, autopay: true })).toBe("Due Oct 22, 2026 · Autopay");
  });
});

describe("budgetPlanText", () => {
  it("reads out income and expense, each planned against actual", () => {
    const plan = {
      income: { plannedCents: 500_000, actualCents: 480_000 },
      expense: { plannedCents: 350_000, actualCents: 390_050 },
    };

    expect(budgetPlanText(plan)).toBe(
      "Income: $5,000.00 planned, $4,800.00 actual. Expense: $3,500.00 planned, $3,900.50 actual.",
    );
  });
});
