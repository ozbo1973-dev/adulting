import { describe, expect, it } from "vitest";
import { baselineCovers, editBaselineLabel, removeAllConfirmation } from "./baseline-text";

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
