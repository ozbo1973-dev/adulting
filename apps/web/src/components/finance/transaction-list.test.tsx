// @vitest-environment jsdom
import type { Category } from "@adulting/api";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TransactionFilters } from "./transaction-list";

afterEach(cleanup);

function category(name: string, archived: boolean): Category {
  return { id: `${name}-id`, name, archived, type: "expense" };
}

describe("TransactionFilters", () => {
  it("marks the chip of an archived Category as archived", () => {
    render(
      <TransactionFilters
        filters={{ month: "2026-12", categoryId: "Groceries-id" }}
        thisMonth="2026-12"
        collections={[]}
        categories={[category("Groceries", true)]}
      />,
    );

    expect(screen.getByText("Groceries (archived)")).toBeTruthy();
  });

  it("names an active Category's chip plainly", () => {
    render(
      <TransactionFilters
        filters={{ month: "2026-12", categoryId: "Groceries-id" }}
        thisMonth="2026-12"
        collections={[]}
        categories={[category("Groceries", false)]}
      />,
    );

    expect(screen.getByText("Groceries")).toBeTruthy();
  });
});
