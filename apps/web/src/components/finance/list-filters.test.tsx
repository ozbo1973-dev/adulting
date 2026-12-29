// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ListFilters } from "./list-filters";

afterEach(cleanup);

function renderFilters() {
  render(
    <ListFilters action="/finance/transactions" filters={{ month: "2026-12", q: "rent" }}>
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
});
