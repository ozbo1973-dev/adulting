import { describe, expect, it } from "vitest";
import { changeLabel, netWorth } from "./net-worth";

describe("net worth", () => {
  it("adds up assets, subtracts debt, and breaks it down by Account", () => {
    const result = netWorth({
      asOf: "2026-10-31",
      since: "2026-09-30",
      accounts: [
        {
          id: "checking",
          name: "Checking",
          type: "checking",
          snapshots: [{ date: "2026-10-01", amountCents: 100_000 }],
        },
        { id: "home", name: "Home", type: "property", snapshots: [{ date: "2026-10-01", amountCents: 40_000_000 }] },
        {
          id: "mortgage",
          name: "Mortgage",
          type: "mortgage",
          snapshots: [{ date: "2026-10-01", amountCents: 30_000_000 }],
        },
      ],
    });

    expect(result.assetsCents).toBe(40_100_000);
    expect(result.debtCents).toBe(30_000_000);
    expect(result.netWorthCents).toBe(10_100_000);
    expect(result.accounts).toEqual([
      expect.objectContaining({
        id: "checking",
        name: "Checking",
        type: "checking",
        balanceCents: 100_000,
        date: "2026-10-01",
      }),
      expect.objectContaining({ id: "home", balanceCents: 40_000_000 }),
      expect.objectContaining({ id: "mortgage", balanceCents: 30_000_000 }),
    ]);
  });

  it("changes by each Account's latest snapshot in the period against its balance at the end of the one before", () => {
    const result = netWorth({
      asOf: "2026-10-31",
      since: "2026-09-30",
      accounts: [
        {
          id: "savings",
          name: "Savings",
          type: "savings",
          snapshots: [
            { date: "2026-09-15", amountCents: 500_000 },
            { date: "2026-10-01", amountCents: 520_000 },
            { date: "2026-10-20", amountCents: 530_000 },
            // After the period, so not in it.
            { date: "2026-11-01", amountCents: 999_999 },
          ],
        },
        {
          id: "card",
          name: "Card",
          type: "credit_card",
          snapshots: [
            { date: "2026-09-01", amountCents: 200_000 },
            { date: "2026-10-05", amountCents: 150_000 },
          ],
        },
      ],
    });

    expect(result.accounts).toEqual([
      expect.objectContaining({
        id: "savings",
        balanceCents: 530_000,
        date: "2026-10-20",
        changeCents: 30_000,
        sinceDate: "2026-09-15",
      }),
      // Debt down 500 is 500 paid down.
      expect.objectContaining({ id: "card", balanceCents: 150_000, changeCents: -50_000 }),
    ]);
    expect(result.change).toEqual({ assetsCents: 30_000, debtCents: -50_000, netWorthCents: 80_000 });
  });

  it("carries the last snapshot forward with zero change when the period has no new one", () => {
    const result = netWorth({
      asOf: "2026-10-31",
      since: "2026-09-30",
      accounts: [
        { id: "home", name: "Home", type: "property", snapshots: [{ date: "2026-03-01", amountCents: 40_000_000 }] },
      ],
    });

    expect(result.accounts).toEqual([
      expect.objectContaining({ id: "home", balanceCents: 40_000_000, date: "2026-03-01", changeCents: 0 }),
    ]);
    expect(result.netWorthCents).toBe(40_000_000);
    expect(result.change).toEqual({ assetsCents: 0, debtCents: 0, netWorthCents: 0 });
  });

  it("measures an Account first recorded in the period from its first snapshot, so opening it isn't a change", () => {
    const result = netWorth({
      asOf: "2026-10-31",
      since: "2026-09-30",
      accounts: [
        {
          id: "brokerage",
          name: "Brokerage",
          type: "investment",
          snapshots: [
            { date: "2026-10-25", amountCents: 1_050_000 },
            { date: "2026-10-10", amountCents: 1_000_000 },
          ],
        },
        { id: "loan", name: "Loan", type: "loan", snapshots: [{ date: "2026-10-12", amountCents: 800_000 }] },
      ],
    });

    expect(result.accounts).toEqual([
      expect.objectContaining({
        id: "brokerage",
        balanceCents: 1_050_000,
        changeCents: 50_000,
        sinceDate: "2026-10-10",
      }),
      expect.objectContaining({ id: "loan", balanceCents: 800_000, changeCents: 0, sinceDate: "2026-10-12" }),
    ]);
    expect(result.change).toEqual({ assetsCents: 50_000, debtCents: 0, netWorthCents: 50_000 });
  });

  it("leaves an Account with no snapshot by the end of the period out of the totals", () => {
    const result = netWorth({
      asOf: "2026-10-31",
      since: "2026-09-30",
      accounts: [
        {
          id: "checking",
          name: "Checking",
          type: "checking",
          snapshots: [{ date: "2026-10-01", amountCents: 100_000 }],
        },
        { id: "card", name: "Card", type: "credit_card", snapshots: [{ date: "2026-11-02", amountCents: 50_000 }] },
      ],
    });

    expect(result.accounts[1]).toEqual({
      id: "card",
      name: "Card",
      type: "credit_card",
      balanceCents: null,
      date: null,
      baseline: false,
      changeCents: null,
      sinceDate: null,
      sinceBaseline: false,
    });
    expect(result.debtCents).toBe(0);
    expect(result.netWorthCents).toBe(100_000);
  });
});

describe("a change in a balance, for people", () => {
  it("calls a liability going down paid down, and going up owed more", () => {
    expect(changeLabel("liability", -50_000)).toBe("Paid down $500.00");
    expect(changeLabel("liability", 12_345)).toBe("Owed $123.45 more");
  });

  it("says whether an asset went up or down", () => {
    expect(changeLabel("cash", 30_000)).toBe("Up $300.00");
    expect(changeLabel("asset", -1)).toBe("Down $0.01");
  });

  it("says when nothing changed", () => {
    expect(changeLabel("liability", 0)).toBe("No change");
    expect(changeLabel("cash", 0)).toBe("No change");
  });
});
