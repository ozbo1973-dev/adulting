import { describe, expect, it } from "vitest";
import { dueDateLine } from "./dashboard-text";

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
