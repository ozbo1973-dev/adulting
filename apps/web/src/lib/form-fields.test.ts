import { describe, expect, it } from "vitest";
import { formFields } from "./form-fields";

/** The readers for a form's data holding `values`. */
function fields(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return formFields(data);
}

describe("text", () => {
  it("is what was typed, trimmed", () => {
    expect(fields({ shop: "  Joe's Garage " }).text("shop")).toBe("Joe's Garage");
  });

  it("is empty for a blank or missing field", () => {
    expect(fields({ shop: "   " }).text("shop")).toBe("");
    expect(fields({}).text("shop")).toBe("");
  });
});

describe("optionalText", () => {
  it("is what was typed, trimmed", () => {
    expect(fields({ accountId: " a1 " }).optionalText("accountId")).toBe("a1");
  });

  it("is null for a blank or missing field", () => {
    expect(fields({ accountId: "  " }).optionalText("accountId")).toBeNull();
    expect(fields({}).optionalText("accountId")).toBeNull();
  });
});

describe("cents", () => {
  it("is an amount in cents", () => {
    expect(fields({ amount: " 1,234.56 " }).cents("amount")).toBe(123_456);
    expect(fields({ amount: "$40" }).cents("amount")).toBe(4_000);
  });

  it("is null for a blank or missing amount", () => {
    expect(fields({ amount: " " }).cents("amount")).toBeNull();
    expect(fields({}).cents("amount")).toBeNull();
  });

  // A Due Date amount that couldn't be read used to be dropped as if it were blank.
  it("is NaN, which the contract refuses, for an amount that can't be read", () => {
    expect(fields({ amount: "abc" }).cents("amount")).toBeNaN();
    expect(fields({ amount: "12.345" }).cents("amount")).toBeNaN();
  });
});

describe("whole", () => {
  it("is a whole number, commas allowed", () => {
    expect(fields({ miles: " 43,760 " }).whole("miles")).toBe(43_760);
    expect(fields({ days: "0" }).whole("days")).toBe(0);
  });

  it("is NaN, which the contract refuses, for a blank or missing figure", () => {
    expect(fields({ days: " " }).whole("days")).toBeNaN();
    expect(fields({}).whole("days")).toBeNaN();
  });

  it("is NaN for a figure that isn't a whole number", () => {
    expect(fields({ days: "2.5" }).whole("days")).toBeNaN();
    expect(fields({ days: "-3" }).whole("days")).toBeNaN();
    expect(fields({ days: "ten" }).whole("days")).toBeNaN();
  });
});

describe("optionalWhole", () => {
  it("is a whole number, commas allowed", () => {
    expect(fields({ miles: "5,000" }).optionalWhole("miles")).toBe(5_000);
  });

  it("is null for a blank or missing figure", () => {
    expect(fields({ miles: " " }).optionalWhole("miles")).toBeNull();
    expect(fields({}).optionalWhole("miles")).toBeNull();
  });

  it("is NaN for a figure that isn't a whole number", () => {
    expect(fields({ miles: "5k" }).optionalWhole("miles")).toBeNaN();
  });
});

describe("list", () => {
  it("is every value given for the field, in order", () => {
    const data = new FormData();
    data.append("maintenanceItemIds", "i1");
    data.append("maintenanceItemIds", "i2");
    expect(formFields(data).list("maintenanceItemIds")).toEqual(["i1", "i2"]);
  });

  it("is empty when none is given", () => {
    expect(fields({}).list("maintenanceItemIds")).toEqual([]);
  });
});
