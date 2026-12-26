import { describe, expect, it } from "vitest";
import { monthlySummary } from "./monthly-summary";

const checking = { id: "checking", name: "Wells Fargo Joint" };
const savings = { id: "savings", name: "Ally Savings" };
const rental = { id: "rental", name: "Rental Checking" };

describe("a Budget Month's summary", () => {
  it("starts from the snapshot on the 1st and ends with the month's income and expenses", () => {
    const summary = monthlySummary({
      month: "2026-10",
      accounts: [{ ...checking, snapshots: [{ date: "2026-10-01", amountCents: 250_000 }] }],
      transactions: [
        { accountId: "checking", date: "2026-10-02", amountCents: 600_000, type: "income" },
        { accountId: "checking", date: "2026-10-05", amountCents: 177_866, type: "expense" },
        { accountId: "checking", date: "2026-10-31", amountCents: 52_438, type: "expense" },
      ],
      transfers: [],
    });

    expect(summary).toEqual({
      startingCents: 250_000,
      accounts: [{ ...checking, startingCents: 250_000, startingBaseline: false }],
      incomeCents: 600_000,
      expenseCents: 230_304,
      savingsCents: 369_696,
      transfersInCents: 0,
      transfersOutCents: 0,
      netTransfersCents: 0,
      endingCents: 619_696,
    });
  });

  it("shows Transfers to and from Accounts out of view as transfers in and out", () => {
    // The Personal Collection's view; "rental" is a cash Account in another Collection.
    const summary = monthlySummary({
      month: "2026-10",
      accounts: [
        { ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] },
        { ...savings, snapshots: [{ date: "2026-10-01", amountCents: 500_000 }] },
      ],
      transactions: [],
      transfers: [
        { fromAccountId: "checking", toAccountId: "rental", date: "2026-10-03", amountCents: 40_000 },
        { fromAccountId: "rental", toAccountId: "savings", date: "2026-10-20", amountCents: 15_000 },
        // Between two Accounts in view: the money stays in view.
        { fromAccountId: "checking", toAccountId: "savings", date: "2026-10-10", amountCents: 30_000 },
        // Another month's.
        { fromAccountId: "checking", toAccountId: "rental", date: "2026-11-01", amountCents: 99_000 },
      ],
    });

    expect(summary).toMatchObject({
      transfersInCents: 15_000,
      transfersOutCents: 40_000,
      netTransfersCents: -25_000,
      savingsCents: 0,
      endingCents: 575_000,
    });
  });

  it("counts a Transfer from cash into a non-cash Account as money out, even in the combined view", () => {
    const summary = monthlySummary({
      month: "2026-10",
      accounts: [{ ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] }],
      transactions: [],
      transfers: [{ fromAccountId: "checking", toAccountId: "brokerage", date: "2026-10-15", amountCents: 20_000 }],
    });

    expect(summary).toMatchObject({ transfersInCents: 0, transfersOutCents: 20_000, endingCents: 80_000 });
  });

  it("nets a Transfer between Collections to zero when both are in view", () => {
    const summary = monthlySummary({
      month: "2026-10",
      accounts: [
        { ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] },
        { ...rental, snapshots: [{ date: "2026-10-01", amountCents: 50_000 }] },
      ],
      transactions: [],
      transfers: [{ fromAccountId: "checking", toAccountId: "rental", date: "2026-10-03", amountCents: 40_000 }],
    });

    expect(summary).toMatchObject({
      transfersInCents: 0,
      transfersOutCents: 0,
      netTransfersCents: 0,
      endingCents: 150_000,
    });
  });

  it("counts only the Transactions in Accounts in view", () => {
    const summary = monthlySummary({
      month: "2026-10",
      accounts: [{ ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] }],
      transactions: [
        { accountId: "checking", date: "2026-10-02", amountCents: 10_000, type: "income" },
        { accountId: "rental", date: "2026-10-02", amountCents: 200_000, type: "income" },
        { accountId: "rental", date: "2026-10-04", amountCents: 70_000, type: "expense" },
      ],
      transfers: [],
    });

    expect(summary).toMatchObject({ incomeCents: 10_000, expenseCents: 0, endingCents: 110_000 });
  });

  describe("starting balance", () => {
    it("falls back to last month's ending balance when an Account's snapshot is older than last month's 1st", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [
          { ...checking, snapshots: [{ date: "2026-09-01", amountCents: 100_000 }] },
          { ...savings, snapshots: [{ date: "2026-10-01", amountCents: 300_000 }] },
        ],
        transactions: [
          { accountId: "checking", date: "2026-09-02", amountCents: 50_000, type: "income" },
          { accountId: "checking", date: "2026-09-30", amountCents: 20_000, type: "expense" },
        ],
        // Moves money between Accounts in view, but September's ending for each Account still counts it.
        transfers: [{ fromAccountId: "checking", toAccountId: "savings", date: "2026-09-15", amountCents: 10_000 }],
      });

      expect(summary.accounts).toEqual([
        { ...checking, startingCents: 120_000, startingBaseline: false },
        { ...savings, startingCents: 300_000, startingBaseline: false },
      ]);
      expect(summary.startingCents).toBe(420_000);
    });

    it("carries an old snapshot forward through every month since, from the first 1st after it", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [{ ...checking, snapshots: [{ date: "2026-08-20", amountCents: 100_000 }] }],
        transactions: [
          // Before September 1st: already in the August 20th balance, as far as the summary knows.
          { accountId: "checking", date: "2026-08-25", amountCents: 99_999, type: "expense" },
          { accountId: "checking", date: "2026-09-10", amountCents: 30_000, type: "income" },
          { accountId: "checking", date: "2026-09-12", amountCents: 5_000, type: "expense" },
        ],
        transfers: [{ fromAccountId: "rental", toAccountId: "checking", date: "2026-09-20", amountCents: 7_000 }],
      });

      expect(summary.startingCents).toBe(132_000);
    });

    it("takes a snapshot dated since last month's 1st as it is", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [
          {
            ...checking,
            snapshots: [
              { date: "2026-09-15", amountCents: 80_000 },
              { date: "2026-08-01", amountCents: 10_000 },
              // After the 1st: it's November's starting point, not October's.
              { date: "2026-10-02", amountCents: 999_999 },
            ],
          },
        ],
        transactions: [{ accountId: "checking", date: "2026-09-20", amountCents: 30_000, type: "income" }],
        transfers: [],
      });

      expect(summary.startingCents).toBe(80_000);
    });

    it("marks a starting balance carried forward from a Baseline balance", () => {
      const summary = monthlySummary({
        month: "2026-01",
        accounts: [
          { ...checking, snapshots: [{ date: "2025-12-31", amountCents: 450_000, baseline: true }] },
          {
            ...savings,
            snapshots: [
              { date: "2025-12-31", amountCents: 100_000, baseline: true },
              { date: "2026-01-01", amountCents: 120_000, baseline: false },
            ],
          },
        ],
        transactions: [],
        transfers: [],
      });

      expect(summary.accounts).toEqual([
        { ...checking, startingCents: 450_000, startingBaseline: true },
        { ...savings, startingCents: 120_000, startingBaseline: false },
      ]);
    });

    it("leaves out an Account with no snapshot by the 1st", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [
          { ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] },
          { ...savings, snapshots: [{ date: "2026-10-15", amountCents: 300_000 }] },
        ],
        transactions: [{ accountId: "savings", date: "2026-10-16", amountCents: 1_000, type: "income" }],
        transfers: [],
      });

      expect(summary.accounts).toEqual([
        { ...checking, startingCents: 100_000, startingBaseline: false },
        { ...savings, startingCents: null, startingBaseline: false },
      ]);
      // Savings' income is the month's, but its balance isn't known, so it isn't in the ending balance.
      expect(summary).toMatchObject({ startingCents: 100_000, incomeCents: 1_000, endingCents: 100_000 });
    });

    it("ends an Account with a starting balance where its own money went, even into an Account left out", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [
          { ...checking, snapshots: [{ date: "2026-10-01", amountCents: 100_000 }] },
          { ...savings, snapshots: [] },
        ],
        transactions: [],
        transfers: [{ fromAccountId: "checking", toAccountId: "savings", date: "2026-10-05", amountCents: 50_000 }],
      });

      expect(summary).toMatchObject({ startingCents: 100_000, netTransfersCents: 0, endingCents: 50_000 });
    });

    it("is unknown, and so is the ending balance, when no Account in view has a snapshot", () => {
      const summary = monthlySummary({
        month: "2026-10",
        accounts: [{ ...checking, snapshots: [] }],
        transactions: [{ accountId: "checking", date: "2026-10-02", amountCents: 10_000, type: "income" }],
        transfers: [],
      });

      expect(summary).toMatchObject({
        startingCents: null,
        incomeCents: 10_000,
        savingsCents: 10_000,
        endingCents: null,
      });
      expect(monthlySummary({ month: "2026-10", accounts: [], transactions: [], transfers: [] })).toMatchObject({
        startingCents: null,
        accounts: [],
        endingCents: null,
      });
    });
  });
});
