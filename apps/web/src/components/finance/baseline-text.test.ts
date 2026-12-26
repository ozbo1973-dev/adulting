import { describe, expect, it } from "vitest";
import {
  baselineCovers,
  baselinePrompt,
  dropBaselinesConfirmation,
  editBaselineLabel,
  removeAllConfirmation,
} from "./baseline-text";

const one = [{ year: "2025" }];
const three = [{ year: "2023" }, { year: "2024" }, { year: "2025" }];

describe("Baseline copy, one year or several", () => {
  it("says which years the Baselines cover", () => {
    expect(baselineCovers(one)).toBe("Your Baseline covers 2025.");
    expect(baselineCovers(three)).toBe("Your Baselines cover 2023–2025.");
  });

  it("names the edit link", () => {
    expect(editBaselineLabel(one)).toBe("Edit your Baseline");
    expect(editBaselineLabel(three)).toBe("Edit your Baselines");
  });

  it("asks before removing every year", () => {
    expect(removeAllConfirmation(one)).toBe("Remove your 2025 Baseline and its Dec 31 balances?");
    expect(removeAllConfirmation(three)).toBe("Remove your Baselines for 2023–2025 and their Dec 31 balances?");
  });
});

describe("the confirmation that a new Budget Month removes Baselines", () => {
  it("names the month and the one Baseline it removes", () => {
    expect(dropBaselinesConfirmation("2025-06", ["2025"])).toEqual({
      title: "Start your budget in June 2025?",
      body: "Your budget will cover 2025, so your 2025 Baseline will be removed. Its income and expense totals are deleted; its Dec 31 balances stay as balance snapshots.",
    });
  });

  it("names every Baseline it removes", () => {
    expect(dropBaselinesConfirmation("2024-06", ["2024", "2025"]).body).toBe(
      "Your budget will cover 2024 and 2025, so your 2024 and 2025 Baselines will be removed. Their income and expense totals are deleted; their Dec 31 balances stay as balance snapshots.",
    );
    expect(dropBaselinesConfirmation("2019-06", ["2023", "2024", "2025"]).body).toContain(
      "so your 2023, 2024 and 2025 Baselines will be removed.",
    );
  });
});

describe("Year Totals' Baseline prompt", () => {
  it("asks for a Baseline when there's none", () => {
    expect(baselinePrompt([], "2026")).toEqual({
      title: "Add a Baseline",
      body: "A Baseline is your figures for a year before you started: each account’s balance on Dec 31, and that year’s income and expenses. Add up to 3 years. Your first year is compared with the year just before it.",
      action: "Add a Baseline",
    });
  });

  it("asks for the year just before the Budget when the newest Baseline is older", () => {
    expect(baselinePrompt([{ year: "2022" }, { year: "2023" }], "2026")).toEqual({
      title: "Add a 2025 Baseline",
      body: "Your newest Baseline is 2023, but your budget starts in 2026, so 2026 has no year to compare with. Add 2025 to compare it.",
      action: "Add 2025",
    });
  });

  it("asks for nothing when the newest Baseline is the year just before the Budget, however few years there are", () => {
    expect(baselinePrompt(one, "2026")).toBeNull();
    expect(baselinePrompt(three, "2026")).toBeNull();
  });
});
