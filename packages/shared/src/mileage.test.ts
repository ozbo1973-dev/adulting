import { describe, expect, it } from "vitest";
import { formatMileage, latestMileage, staleMileageDays } from "./mileage";

describe("format mileage", () => {
  it("names a mileage in miles, grouped by thousands", () => {
    expect(formatMileage(0)).toBe("0 mi");
    expect(formatMileage(43_760)).toBe("43,760 mi");
    expect(formatMileage(1_234_567)).toBe("1,234,567 mi");
  });
});

describe("latest mileage", () => {
  it("is the reading with the latest date, whatever the order given", () => {
    const readings = [
      { date: "2026-03-01", mileage: 42_100 },
      { date: "2026-05-10", mileage: 43_900 },
      { date: "2026-04-02", mileage: 43_000 },
    ];

    expect(latestMileage(readings)).toEqual({ date: "2026-05-10", mileage: 43_900 });
  });

  it("takes the higher mileage when two sources share a date", () => {
    // e.g. a Mileage Reading and a Service Record on the same day.
    const readings = [
      { date: "2026-05-10", mileage: 43_900, source: "reading" },
      { date: "2026-05-10", mileage: 43_950, source: "service" },
      { date: "2026-05-10", mileage: 43_920, source: "reading" },
    ];

    expect(latestMileage(readings)).toEqual({ date: "2026-05-10", mileage: 43_950, source: "service" });
  });

  it("is undefined with no readings", () => {
    expect(latestMileage([])).toBeUndefined();
  });
});

describe("stale mileage", () => {
  it("says how many days old the latest reading is once it's more than 30 days old", () => {
    expect(staleMileageDays({ date: "2026-09-19", mileage: 1 }, "2026-10-20")).toBe(31);
    // Across a year end and a leap day.
    expect(staleMileageDays({ date: "2027-12-15", mileage: 1 }, "2028-03-01")).toBe(77);
  });

  it("stays quiet for a reading 30 days old or newer", () => {
    expect(staleMileageDays({ date: "2026-09-20", mileage: 1 }, "2026-10-20")).toBeUndefined();
    expect(staleMileageDays({ date: "2026-10-20", mileage: 1 }, "2026-10-20")).toBeUndefined();
  });
});
