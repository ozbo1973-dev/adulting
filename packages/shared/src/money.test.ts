import { describe, expect, it } from "vitest";
import { centsFromText, formatCents, textFromCents } from "./money";

describe("money", () => {
  it("reads an amount people type as cents", () => {
    expect(centsFromText("1,234.56")).toBe(123_456);
    expect(centsFromText(" $4,128.77 ")).toBe(412_877);
    expect(centsFromText("0.1")).toBe(10);
    expect(centsFromText("-20")).toBe(-2_000);
  });

  it("writes cents back as an amount to edit", () => {
    expect(textFromCents(123_456)).toBe("1234.56");
    expect(centsFromText(textFromCents(-5))).toBe(-5);
  });

  it("can't read a blank, a third decimal place or words", () => {
    expect(centsFromText("")).toBeUndefined();
    expect(centsFromText("1.234")).toBeUndefined();
    expect(centsFromText("ten")).toBeUndefined();
  });

  it("shows cents as dollars", () => {
    expect(formatCents(123_456)).toBe("$1,234.56");
    expect(formatCents(-2_000)).toBe("-$20.00");
  });
});
