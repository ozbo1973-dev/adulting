import { describe, expect, it } from "vitest";
import { addMonths, formatMonth, lastDayOf, monthOf } from "./budget-month";

describe("budget months", () => {
  it("is the month a calendar date falls in", () => {
    expect(monthOf("2026-10-16")).toBe("2026-10");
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
});
