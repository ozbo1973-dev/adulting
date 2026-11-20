import { describe, expect, it } from "vitest";
import { formatInstantIn } from "./instant";

describe("an instant for people", () => {
  it("is shown in the time zone given, naming it", () => {
    expect(formatInstantIn(new Date("2026-11-16T09:30:00Z"), "America/Denver")).toBe("Nov 16, 2026, 2:30 AM MST");
  });

  it("is shown in UTC without a time zone", () => {
    expect(formatInstantIn(new Date("2026-11-16T09:30:00Z"), null)).toBe("Nov 16, 2026, 9:30 AM UTC");
  });
});
