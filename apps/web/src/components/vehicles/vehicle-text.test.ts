import type { MaintenanceSuggestion } from "@adulting/shared";
import { describe, expect, it } from "vitest";
import { startingItems, suggestionField } from "./vehicle-text";

const suggestions: MaintenanceSuggestion[] = [
  { name: "Oil change", repeat: "from_completion", intervalMonths: 6, intervalMiles: 5_000, tickedByDefault: false },
  { name: "Tire rotation", repeat: "from_completion", intervalMonths: 6, intervalMiles: 7_500, tickedByDefault: false },
  { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDateLabel: "Expires", tickedByDefault: true },
];

/** The add-Vehicle form's suggested list as submitted: `fields` maps each suggestion's index to what it holds. */
function formData(fields: Record<number, Record<string, string>>) {
  const data = new FormData();
  for (const [index, values] of Object.entries(fields)) {
    for (const [field, value] of Object.entries(values)) data.set(suggestionField(Number(index), field), value);
  }
  return data;
}

describe("startingItems", () => {
  it("is exactly the ticked suggestions, at the intervals and expiry date entered", () => {
    const data = formData({
      0: { ticked: "on", intervalMonths: "4", intervalMiles: "3,000" },
      1: { intervalMonths: "6", intervalMiles: "7,500" },
      2: { ticked: "on", intervalMonths: "24", dueDate: "2027-03-31" },
    });

    expect(startingItems(data, suggestions)).toEqual([
      { name: "Oil change", repeat: "from_completion", intervalMonths: 4, intervalMiles: 3_000 },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 24, dueDate: "2027-03-31" },
    ]);
  });

  it("takes a blank interval as none, and a blank expiry date as none for the contract to ask for", () => {
    const data = formData({
      0: { ticked: "on", intervalMonths: "", intervalMiles: "5000" },
      2: { ticked: "on", intervalMonths: "12", dueDate: "" },
    });

    expect(startingItems(data, suggestions)).toEqual([
      { name: "Oil change", repeat: "from_completion", intervalMonths: null, intervalMiles: 5_000 },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDate: null },
    ]);
  });

  it("is empty when nothing is ticked", () => {
    expect(startingItems(formData({ 2: { intervalMonths: "12", dueDate: "2027-03-31" } }), suggestions)).toEqual([]);
  });
});
