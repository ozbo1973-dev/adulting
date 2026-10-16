import { describe, expect, it } from "vitest";
import { ACCOUNT_TYPES, accountGroup, accountTypeLabel, isCashAccount } from "./account-types";

describe("account types", () => {
  it("groups each type as cash, liability or asset", () => {
    expect(ACCOUNT_TYPES.filter((type) => accountGroup(type) === "cash")).toEqual(["checking", "savings", "cash"]);
    expect(ACCOUNT_TYPES.filter((type) => accountGroup(type) === "liability")).toEqual([
      "credit_card",
      "loan",
      "mortgage",
      "other_liability",
    ]);
    expect(ACCOUNT_TYPES.filter((type) => accountGroup(type) === "asset")).toEqual([
      "property",
      "investment",
      "retirement",
      "insurance",
      "other_asset",
    ]);
  });

  it("only treats checking, savings and cash as cash accounts", () => {
    expect(isCashAccount("savings")).toBe(true);
    expect(isCashAccount("credit_card")).toBe(false);
    expect(isCashAccount("investment")).toBe(false);
  });

  it("names each type for people", () => {
    expect(accountTypeLabel("credit_card")).toBe("Credit Card");
    expect(accountTypeLabel("other_liability")).toBe("Other liability");
  });
});
