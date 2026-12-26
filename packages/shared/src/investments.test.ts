import { describe, expect, it } from "vitest";
import { investments } from "./investments";

describe("investments", () => {
  it("gives each Account its latest balance on or before the date, totalled by type and overall", () => {
    const result = investments({
      asOf: "2026-10-18",
      accounts: [
        {
          id: "brokerage",
          name: "Brokerage",
          type: "investment",
          snapshots: [
            { date: "2026-09-30", amountCents: 2_000_000 },
            // After the date, so not in view.
            { date: "2026-10-31", amountCents: 9_999_999 },
          ],
        },
        {
          id: "401k",
          name: "401(k)",
          type: "retirement",
          snapshots: [{ date: "2026-06-30", amountCents: 10_000_000 }],
        },
        { id: "ira", name: "IRA", type: "retirement", snapshots: [{ date: "2026-07-01", amountCents: 3_000_000 }] },
      ],
    });

    expect(result.totalCents).toBe(15_000_000);
    expect(result.types).toEqual([
      expect.objectContaining({
        type: "investment",
        totalCents: 2_000_000,
        accounts: [
          expect.objectContaining({ id: "brokerage", name: "Brokerage", balanceCents: 2_000_000, date: "2026-09-30" }),
        ],
      }),
      expect.objectContaining({
        type: "retirement",
        totalCents: 13_000_000,
        accounts: [expect.objectContaining({ id: "401k" }), expect.objectContaining({ id: "ira" })],
      }),
      expect.objectContaining({ type: "insurance", totalCents: 0, accounts: [] }),
    ]);
  });

  it("changes each Account by its latest snapshot against the one before it, summed by type and overall", () => {
    const result = investments({
      asOf: "2026-10-18",
      accounts: [
        {
          id: "401k",
          name: "401(k)",
          type: "retirement",
          snapshots: [
            { date: "2026-09-30", amountCents: 10_500_000 },
            { date: "2026-03-31", amountCents: 9_000_000 },
            { date: "2026-06-30", amountCents: 10_000_000 },
          ],
        },
        {
          id: "ira",
          name: "IRA",
          type: "retirement",
          snapshots: [
            { date: "2026-01-01", amountCents: 3_000_000 },
            { date: "2026-07-01", amountCents: 2_800_000 },
          ],
        },
        // One snapshot: nothing to change from.
        {
          id: "policy",
          name: "Policy",
          type: "insurance",
          snapshots: [{ date: "2026-05-01", amountCents: 1_000_000 }],
        },
        { id: "new", name: "New", type: "investment", snapshots: [] },
      ],
    });

    const lines = result.types.flatMap((each) => each.accounts);
    expect(lines).toEqual([
      {
        id: "new",
        name: "New",
        type: "investment",
        balanceCents: null,
        date: null,
        baseline: false,
        previousDate: null,
        previousBaseline: false,
        changeCents: null,
      },
      {
        id: "401k",
        name: "401(k)",
        type: "retirement",
        balanceCents: 10_500_000,
        date: "2026-09-30",
        baseline: false,
        previousDate: "2026-06-30",
        previousBaseline: false,
        changeCents: 500_000,
      },
      {
        id: "ira",
        name: "IRA",
        type: "retirement",
        balanceCents: 2_800_000,
        date: "2026-07-01",
        baseline: false,
        previousDate: "2026-01-01",
        previousBaseline: false,
        changeCents: -200_000,
      },
      {
        id: "policy",
        name: "Policy",
        type: "insurance",
        balanceCents: 1_000_000,
        date: "2026-05-01",
        baseline: false,
        previousDate: null,
        previousBaseline: false,
        changeCents: null,
      },
    ]);
    // Neither the new Account nor the policy has an earlier snapshot to change from.
    expect(result.types.map((each) => each.changeCents)).toEqual([null, 300_000, null]);
    expect(result.changeCents).toBe(300_000);
  });

  it("changes against the snapshot before the latest one in view, not one after the date", () => {
    const result = investments({
      asOf: "2026-08-01",
      accounts: [
        {
          id: "brokerage",
          name: "Brokerage",
          type: "investment",
          snapshots: [
            { date: "2026-06-30", amountCents: 2_100_000 },
            { date: "2026-09-30", amountCents: 2_500_000 },
            { date: "2026-03-31", amountCents: 2_000_000 },
          ],
        },
      ],
    });

    expect(result.types[0]!.accounts[0]).toMatchObject({
      balanceCents: 2_100_000,
      previousDate: "2026-03-31",
      changeCents: 100_000,
    });
  });

  it("has no total change when no Account in it has an earlier snapshot", () => {
    const result = investments({
      asOf: "2026-10-18",
      accounts: [
        {
          id: "policy",
          name: "Policy",
          type: "insurance",
          snapshots: [{ date: "2026-05-01", amountCents: 1_000_000 }],
        },
      ],
    });

    expect(result.changeCents).toBeNull();
    expect(result.types.map((each) => each.changeCents)).toEqual([null, null, null]);
  });

  it("marks a balance, or the one it changed from, that the user entered as their Baseline", () => {
    const result = investments({
      asOf: "2026-06-30",
      accounts: [
        {
          id: "ira",
          name: "IRA",
          type: "retirement",
          snapshots: [{ date: "2025-12-31", baseline: true, amountCents: 900_000 }],
        },
        {
          id: "brokerage",
          name: "Brokerage",
          type: "investment",
          snapshots: [
            { date: "2025-12-31", baseline: true, amountCents: 100_000 },
            { date: "2026-06-01", amountCents: 120_000 },
          ],
        },
      ],
    });

    expect(result.types[1]!.accounts[0]).toMatchObject({
      balanceCents: 900_000,
      baseline: true,
      previousBaseline: false,
    });
    expect(result.types[0]!.accounts[0]).toMatchObject({
      changeCents: 20_000,
      baseline: false,
      previousBaseline: true,
    });
  });
});
