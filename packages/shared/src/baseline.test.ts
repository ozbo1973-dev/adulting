import { describe, expect, it } from "vitest";
import { baselineDate, baselineFor, monthReachesBaseline, newestBaseline } from "./baseline";

describe("baseline", () => {
  it("closes its balances on Dec 31 of its year", () => {
    expect(baselineDate("2025")).toBe("2025-12-31");
  });

  it("is reached by a Budget Month inside or before its year, and by none after", () => {
    expect(monthReachesBaseline("2025", "2025-12")).toBe(true);
    expect(monthReachesBaseline("2025", "2025-01")).toBe(true);
    expect(monthReachesBaseline("2025", "2019-06")).toBe(true);
    expect(monthReachesBaseline("2025", "2026-01")).toBe(false);
  });

  describe("a run of Baseline years, oldest first", () => {
    const run = [{ year: "2023" }, { year: "2024" }, { year: "2025" }];

    it("has the newest year last, and none when the run is empty", () => {
      expect(newestBaseline(run)).toEqual({ year: "2025" });
      expect(newestBaseline([])).toBeUndefined();
    });

    it("finds the Baseline for a year, and none for a year it doesn't cover", () => {
      expect(baselineFor(run, "2024")).toEqual({ year: "2024" });
      expect(baselineFor(run, "2026")).toBeUndefined();
      expect(baselineFor([], "2025")).toBeUndefined();
    });
  });
});
