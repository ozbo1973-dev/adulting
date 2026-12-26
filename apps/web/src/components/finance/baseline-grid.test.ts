import { baselineInputSchema } from "@adulting/validation";
import { describe, expect, it } from "vitest";
import {
  baselineInput,
  carriedBalance,
  gridError,
  gridYears,
  invalidRunMessage,
  newerYear,
  olderYear,
  withoutOldest,
  withYear,
  type GridYear,
} from "./baseline-grid";

function column(year: string, balances: Record<string, string> = {}): GridYear {
  return { year, income: "", expenses: "", balances };
}

describe("the years the grid offers to add", () => {
  it("offers the newest allowed year first, when there's no Baseline yet, and nothing newer", () => {
    expect(olderYear([], 2025)).toBe("2025");
    expect(newerYear([], 2025)).toBeUndefined();
  });

  it("offers the next older year on the left until there are 3", () => {
    expect(olderYear([column("2024"), column("2025")], 2025)).toBe("2023");
    expect(olderYear([column("2023"), column("2024"), column("2025")], 2025)).toBeUndefined();
  });

  it("offers the next newer year on the right while there's a gap before the budget, within 3", () => {
    expect(newerYear([column("2023")], 2025)).toBe("2024");
    expect(newerYear([column("2025")], 2025)).toBeUndefined();
    expect(newerYear([column("2021"), column("2022"), column("2023")], 2025)).toBeUndefined();
  });
});

describe("adding and removing years", () => {
  it("adds a blank column in order, oldest first", () => {
    expect(withYear([column("2024")], "2023").map(({ year }) => year)).toEqual(["2023", "2024"]);
    expect(withYear([column("2024")], "2025")).toEqual([column("2024"), column("2025")]);
  });

  it("removes only the oldest year", () => {
    expect(withoutOldest([column("2023"), column("2024"), column("2025")]).map(({ year }) => year)).toEqual([
      "2024",
      "2025",
    ]);
    expect(withoutOldest([column("2025")])).toEqual([]);
  });
});

describe("what a blank balance shows", () => {
  const years = [column("2023", { checking: "1200.00" }), column("2024", { checking: "" }), column("2025")];

  it("shows the nearest older year's figure, which carries forward", () => {
    expect(carriedBalance(years, "2025", "checking")).toBe("1200.00");
    expect(
      carriedBalance([column("2024", { checking: "5" }), column("2025", { checking: "7" })], "2025", "checking"),
    ).toBe("5");
  });

  it("shows No balance when no older year has one", () => {
    expect(carriedBalance(years, "2023", "checking")).toBe("No balance");
    expect(carriedBalance(years, "2025", "savings")).toBe("No balance");
  });
});

const CHECKING = "0b7e3c1a-3f4e-4a8b-9c1d-2e5f6a7b8c9d";
const SAVINGS = "1c8f4d2b-4a5f-4b9c-8d2e-3f6a7b8c9d0e";

describe("saving the run", () => {
  it("opens a saved run as typed text, oldest first", () => {
    const run = [
      {
        year: "2024",
        incomeCents: 9_840_000,
        expenseCents: 8_965_050,
        balances: [{ accountId: CHECKING, amountCents: 120_000 }],
      },
      { year: "2025", incomeCents: 100_000, expenseCents: 0, balances: [] },
    ];
    expect(gridYears(run)).toEqual([
      { year: "2024", income: "98400.00", expenses: "89650.50", balances: { [CHECKING]: "1200.00" } },
      { year: "2025", income: "1000.00", expenses: "0.00", balances: {} },
    ]);
  });

  it("sends every year with its totals in cents, leaving blank balances out", () => {
    const years: GridYear[] = [
      { year: "2024", income: "98,400", expenses: "89650.50", balances: { [CHECKING]: "1,200", [SAVINGS]: " " } },
      { year: "2025", income: "1000", expenses: "0", balances: { [SAVINGS]: "0" } },
    ];
    expect(baselineInputSchema.parse(baselineInput(years))).toEqual({
      years: [
        {
          year: "2024",
          incomeCents: 9_840_000,
          expenseCents: 8_965_050,
          balances: [{ accountId: CHECKING, amountCents: 120_000 }],
        },
        { year: "2025", incomeCents: 100_000, expenseCents: 0, balances: [{ accountId: SAVINGS, amountCents: 0 }] },
      ],
    });
  });

  it("leaves a blank or unreadable total for the contract to refuse", () => {
    expect(
      baselineInputSchema.safeParse(baselineInput([{ year: "2025", income: "", expenses: "0", balances: {} }])).success,
    ).toBe(false);
    expect(
      baselineInputSchema.safeParse(baselineInput([{ year: "2025", income: "abc", expenses: "0", balances: {} }]))
        .success,
    ).toBe(false);
    expect(
      baselineInputSchema.safeParse(
        baselineInput([{ year: "2025", income: "1", expenses: "0", balances: { [CHECKING]: "x" } }]),
      ).success,
    ).toBe(false);
  });
});

describe("what a refused save shows", () => {
  const accounts = [{ id: CHECKING, name: "Checking" }];

  it("names the Account and year of a taken date, and highlights its cell", () => {
    const body = {
      error: "baseline_date_taken",
      year: "2024",
      accountId: CHECKING,
      message: "An account already has…",
    };
    expect(gridError(body, accounts)).toEqual({
      message:
        "Checking already has a balance of its own on Dec 31, 2024. Delete that balance, or leave Checking's 2024 Baseline balance blank.",
      cell: { year: "2024", accountId: CHECKING },
    });
  });

  it("shows the API's message, naming the year, for the other refusals", () => {
    const message = "Your budget already covers 2026, so it can't have a Baseline. Remove 2026 and save again.";
    expect(gridError({ error: "baseline_overlaps_budget", year: "2026", message }, accounts)).toEqual({ message });
    expect(
      gridError({ error: "invalid_body", issues: [{ message: "Enter at most 3 Baseline years." }] }, accounts),
    ).toEqual({
      message: "Enter at most 3 Baseline years.",
    });
    expect(gridError(undefined, accounts)).toEqual({ message: "Couldn't save your change. Try again." });
  });
});

describe("what a run the contract refuses shows", () => {
  it("names the year a figure is missing or unreadable in", () => {
    const years: GridYear[] = [
      { year: "2024", income: "1", expenses: "1", balances: {} },
      { year: "2025", income: "", expenses: "1", balances: {} },
    ];
    const parsed = baselineInputSchema.safeParse(baselineInput(years));
    expect(parsed.success).toBe(false);
    expect(invalidRunMessage(parsed.error!.issues, years)).toMatch(/^2025: \S/);
  });

  it("shows a problem with the run as a whole as it is", () => {
    const issues = [{ path: ["years"], message: "Enter at most 3 Baseline years." }];
    expect(invalidRunMessage(issues, [])).toBe("Enter at most 3 Baseline years.");
  });
});
