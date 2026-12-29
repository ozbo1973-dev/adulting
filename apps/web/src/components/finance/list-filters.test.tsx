// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ListFilters } from "./list-filters";

afterEach(cleanup);

function renderFilters(filters: Record<string, string | undefined> = { month: "2026-12", q: "rent" }) {
  render(
    <ListFilters action="/finance/transactions" filters={filters} thisMonth="2026-12" labels={[]}>
      <label>
        Category
        <select name="categoryId" />
      </label>
    </ListFilters>,
  );
}

async function pressFilters() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  });
}

describe("ListFilters", () => {
  it("starts with the fields hidden behind a closed Filters button", () => {
    renderFilters();

    expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Search descriptions")).toBeNull();
    expect(screen.queryByLabelText("Category")).toBeNull();
    expect(screen.queryByRole("button", { name: "Filter" })).toBeNull();
  });

  it("shows the fields, with the filters applied, when Filters is pressed, and hides them when pressed again", async () => {
    renderFilters();

    await pressFilters();
    expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Search descriptions")).toHaveProperty("value", "rent");
    expect(screen.getByLabelText("Month (leave blank for all)")).toHaveProperty("value", "2026-12");
    expect(screen.getByLabelText("Category")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();

    await pressFilters();
    expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Search descriptions")).toBeNull();
  });

  it("names the month in a chip", () => {
    renderFilters({ month: "2026-12" });

    expect(screen.getByText("December 2026")).toBeTruthy();
  });

  it("shows All months in the month chip when the month is cleared", () => {
    renderFilters({});

    expect(screen.getByText("All months")).toBeTruthy();
  });

  it("shows a search as a quoted chip after the month", () => {
    renderFilters({ month: "2026-11", q: "rent" });

    const month = screen.getByText("November 2026");
    const search = screen.getByText("“rent”");
    expect(month.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the labels passed in by the page as chips after the month and search, in order", () => {
    render(
      <ListFilters
        action="/finance/transactions"
        filters={{ month: "2026-12", q: "rent", categoryId: "c", accountId: "a" }}
        thisMonth="2026-12"
        labels={["Groceries", "Checking"]}
      >
        <span />
      </ListFilters>,
    );

    const chips = ["December 2026", "“rent”", "Groceries", "Checking"].map((text) => screen.getByText(text));
    for (const [index, chip] of chips.slice(1).entries()) {
      expect(chips[index]!.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("shows no search chip without a search", () => {
    renderFilters({ month: "2026-12" });

    expect(screen.queryByText(/“/)).toBeNull();
  });

  it("shows only the month chip, and no Clear filters, at the default", () => {
    renderFilters({ month: "2026-12" });

    expect(screen.getByText("December 2026")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
  });

  it.each([
    ["another month", { month: "2026-11" }],
    ["every month", {}],
    ["a search", { month: "2026-12", q: "rent" }],
    ["another filter", { month: "2026-12", categoryId: "4b6c1f0e-8a52-4f8e-9a51-3f0c2d7e9b10" }],
  ])("offers Clear filters, linking to the page with no params, for %s", (_, filters) => {
    renderFilters(filters);

    expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/finance/transactions");
  });
});
