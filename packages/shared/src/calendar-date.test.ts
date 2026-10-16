import { describe, expect, it } from "vitest";
import { calendarDateIn, formatCalendarDate } from "./calendar-date";

describe("calendar dates", () => {
  it("is the date it is in the time zone at that instant", () => {
    const instant = new Date("2026-10-16T03:30:00Z");

    expect(calendarDateIn("UTC", instant)).toBe("2026-10-16");
    expect(calendarDateIn("America/Denver", instant)).toBe("2026-10-15");
  });

  it("shows a date for people, without shifting it by a time zone", () => {
    expect(formatCalendarDate("2026-03-01")).toBe("Mar 1, 2026");
  });
});
