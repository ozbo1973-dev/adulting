import { describe, expect, it } from "vitest";
import { baselineBlocksMonth, baselineDate, baselineFor, baselineLabel, newestBaseline } from "./baseline";

describe("baseline", () => {
  it("covers its calendar year from its start month, and is labelled with the months covered", () => {
    expect(baselineLabel("2025-01")).toBe("2025");
    expect(baselineLabel("2024-08")).toBe("2024 (Aug–Dec)");
    expect(baselineLabel("2024-12")).toBe("2024 (Dec)");
  });

  it("closes its balances on Dec 31 of its year, whatever month it starts", () => {
    expect(baselineDate("2025-01")).toBe("2025-12-31");
    expect(baselineDate("2024-08")).toBe("2024-12-31");
  });

  it("blocks a Budget Month inside or before its year, and none after", () => {
    expect(baselineBlocksMonth("2025-08", "2025-12")).toBe(true);
    // Before the Baseline starts is still before its year ends.
    expect(baselineBlocksMonth("2025-08", "2025-03")).toBe(true);
    expect(baselineBlocksMonth("2025-08", "2019-06")).toBe(true);
    expect(baselineBlocksMonth("2025-08", "2026-01")).toBe(false);
  });

  describe("a run of Baseline years, oldest first", () => {
    const run = [{ startMonth: "2023-06" }, { startMonth: "2024-01" }, { startMonth: "2025-01" }];

    it("has the newest year last, and none when the run is empty", () => {
      expect(newestBaseline(run)).toEqual({ startMonth: "2025-01" });
      expect(newestBaseline([])).toBeUndefined();
    });

    it("finds the Baseline for a year, including one starting after January, and none for a year it doesn't cover", () => {
      expect(baselineFor(run, "2024")).toEqual({ startMonth: "2024-01" });
      expect(baselineFor(run, "2023")).toEqual({ startMonth: "2023-06" });
      expect(baselineFor(run, "2026")).toBeUndefined();
      expect(baselineFor([], "2025")).toBeUndefined();
    });
  });
});
