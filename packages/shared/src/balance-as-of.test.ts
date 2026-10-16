import { describe, expect, it } from "vitest";
import { balanceAsOf } from "./balance-as-of";

const snapshots = [
  { date: "2026-03-01", amountCents: 120_000 },
  { date: "2026-01-15", amountCents: 100_000 },
  { date: "2026-02-01", amountCents: 110_000 },
];

describe("balance as of a date", () => {
  it("is the latest snapshot on or before the date", () => {
    expect(balanceAsOf(snapshots, "2026-02-20")).toEqual({ date: "2026-02-01", amountCents: 110_000 });
    expect(balanceAsOf(snapshots, "2026-03-01")).toEqual({ date: "2026-03-01", amountCents: 120_000 });
  });

  it("carries the last snapshot forward when there is no newer one", () => {
    expect(balanceAsOf(snapshots, "2026-12-31")).toEqual({ date: "2026-03-01", amountCents: 120_000 });
  });

  it("is undefined before the first snapshot, or with none", () => {
    expect(balanceAsOf(snapshots, "2026-01-14")).toBeUndefined();
    expect(balanceAsOf([], "2026-01-14")).toBeUndefined();
  });
});
