import { describe, expect, it } from "vitest";
import { currentNavHref } from "./nav";

describe("currentNavHref", () => {
  it("is the item for the page itself", () => {
    expect(currentNavHref("/finance/transactions")).toBe("/finance/transactions");
    expect(currentNavHref("/reminders")).toBe("/reminders");
    expect(currentNavHref("/settings")).toBe("/settings");
  });

  it("is the item a detail page sits under", () => {
    expect(currentNavHref("/finance/budget/2026-03")).toBe("/finance/budget");
    expect(currentNavHref("/finance/accounts/0b7c6f5e-1d2a-4c1e-9a7e-3f1f2b9d8c11")).toBe("/finance/accounts");
    expect(currentNavHref("/vehicles/0b7c6f5e-1d2a-4c1e-9a7e-3f1f2b9d8c11")).toBe("/vehicles");
  });

  it("doesn't mistake a page for another whose path it starts with", () => {
    expect(currentNavHref("/finance/baseline")).toBe("/finance/baseline");
    expect(currentNavHref("/finance/budgeting")).toBeUndefined();
  });

  it("is no item on the dashboard or a page outside the nav", () => {
    expect(currentNavHref("/")).toBeUndefined();
    expect(currentNavHref("/privacy")).toBeUndefined();
  });
});
