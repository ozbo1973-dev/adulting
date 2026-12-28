import { describe, expect, it } from "vitest";
import {
  addMonths,
  formatMonth,
  formatShortMonth,
  lastDayOf,
  monthHasTransactionsReason,
  monthIn,
  monthOf,
} from "./budget-month";

describe("budget months", () => {
  it("is the month a calendar date falls in", () => {
    expect(monthOf("2026-10-16")).toBe("2026-10");
  });

  it("is the month it is now in the user's time zone", () => {
    const instant = new Date("2026-11-01T03:00:00Z");
    expect(monthIn("America/Denver", instant)).toBe("2026-10");
    expect(monthIn("Asia/Tokyo", instant)).toBe("2026-11");
  });

  it("counts months forwards and backwards across years", () => {
    expect(addMonths("2026-10", 1)).toBe("2026-11");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-10", -14)).toBe("2025-08");
  });

  it("ends on the month's last calendar date", () => {
    expect(lastDayOf("2026-10")).toBe("2026-10-31");
    expect(lastDayOf("2026-09")).toBe("2026-09-30");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(lastDayOf("2026-12")).toBe("2026-12-31");
  });

  it("shows a month for people", () => {
    expect(formatMonth("2026-10")).toBe("October 2026");
    expect(formatMonth("2027-01")).toBe("January 2027");
  });

  it("shows a month's short name", () => {
    expect(formatShortMonth("2026-10")).toBe("Oct");
    expect(formatShortMonth("2026-01")).toBe("Jan");
  });

  it("says why a month with Transactions dated in it can't be removed, and what to do", () => {
    expect(monthHasTransactionsReason(1)).toBe(
      "Has 1 transaction dated in it. Move or delete them to remove this month.",
    );
    expect(monthHasTransactionsReason(12)).toBe(
      "Has 12 transactions dated in it. Move or delete them to remove this month.",
    );
  });
});
