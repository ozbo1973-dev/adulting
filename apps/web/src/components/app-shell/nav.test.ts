import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentNavHref, financeNav } from "./nav";

describe("financeNav", () => {
  it("lists every top-level Finance page, and only those", () => {
    const finance = join(import.meta.dirname, "../../app/(app)/finance");
    const pages = readdirSync(finance, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(finance, entry.name, "page.tsx")))
      .map((entry) => `/finance/${entry.name}`);

    expect(pages.length).toBeGreaterThan(0);
    expect(financeNav.map(({ href }) => href).sort()).toEqual(pages.sort());
  });

  it("lists the everyday pages first, then the four Setup pages, in that order", () => {
    expect(financeNav.map(({ label }) => label)).toEqual([
      "Budget",
      "Transactions",
      "Transfers",
      "Net Worth",
      "Investments",
      "Year Totals",
      "Accounts",
      "Categories",
      "Due Dates",
      "Baseline",
    ]);
    expect(financeNav.filter(({ group }) => group === "setup").map(({ label }) => label)).toEqual([
      "Accounts",
      "Categories",
      "Due Dates",
      "Baseline",
    ]);
  });
});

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
