// Assets, debt and estimated net worth, from Balance Snapshots alone (ADR 0001): cash and other assets
// add up, liabilities (positive amounts owed) are subtracted.
import { accountKind, type AccountKind, type AccountType } from "./account-types";
import { balanceAsOf, type DatedBalance } from "./balance-as-of";
import { formatCents } from "./money";

/** An Account in view, with its Balance Snapshots in any order. */
export type NetWorthAccount = { id: string; name: string; type: AccountType; snapshots: readonly DatedBalance[] };

export type NetWorthLine = {
  id: string;
  name: string;
  type: AccountType;
  /** Its latest snapshot on or before `asOf`, and that snapshot's date; null when it has none yet. */
  balanceCents: number | null;
  date: string | null;
  /** Whether that snapshot is a Baseline balance, entered by the user. */
  baseline: boolean;
  /** How much the balance moved since the end of the period before; null with no balance. */
  changeCents: number | null;
  /**
   * The date of the snapshot it moved from: its latest on or before the end of the period before or, first
   * recorded during the period, its first; null with no balance.
   */
  sinceDate: string | null;
  /** Whether the snapshot it moved from is a Baseline balance. */
  sinceBaseline: boolean;
};

/** How much assets, debt and net worth moved; debt going down is debt paid down, and adds to net worth. */
export type NetWorthChange = { assetsCents: number; debtCents: number; netWorthCents: number };

export type NetWorth = {
  /** Cash and other assets. */
  assetsCents: number;
  /** Liabilities, as amounts owed. */
  debtCents: number;
  /** Assets minus debt. */
  netWorthCents: number;
  /** Each Account in view, in the order given. */
  accounts: NetWorthLine[];
  /** The sum of the Accounts' changes. */
  change: NetWorthChange;
};

function sum(cents: number[]) {
  return cents.reduce((total, each) => total + each, 0);
}

/** The earliest snapshot dated after `date`, or undefined if there is none. */
function firstAfter<T extends DatedBalance>(snapshots: readonly T[], date: string): T | undefined {
  let first: T | undefined;
  for (const snapshot of snapshots) {
    if (snapshot.date > date && (first === undefined || snapshot.date < first.date)) first = snapshot;
  }
  return first;
}

/**
 * The Accounts' balances at the end of a period and how they moved since the end of the one before. An
 * Account's balance is its latest snapshot on or before `asOf`, so with no new snapshot in the period the
 * last one carries forward with zero change. One first recorded during the period changes from its first
 * snapshot, as the spec's year totals measure a year with no earlier balance.
 */
export function netWorth({
  asOf,
  since,
  accounts,
}: {
  /** The end of the period, "YYYY-MM-DD". */
  asOf: string;
  /** The end of the period before. */
  since: string;
  accounts: readonly NetWorthAccount[];
}): NetWorth {
  const lines = accounts.map(({ id, name, type, snapshots }): NetWorthLine => {
    const latest = balanceAsOf(snapshots, asOf);
    if (!latest) {
      return { id, name, type, balanceCents: null, date: null, baseline: false, changeCents: null, sinceDate: null, sinceBaseline: false };
    }
    // First recorded during the period, it moved from its first snapshot: being added isn't a change.
    const before = balanceAsOf(snapshots, since) ?? firstAfter(snapshots, since)!;
    return {
      id,
      name,
      type,
      balanceCents: latest.amountCents,
      date: latest.date,
      baseline: latest.baseline === true,
      changeCents: latest.amountCents - before.amountCents,
      sinceDate: before.date,
      sinceBaseline: before.baseline === true,
    };
  });
  /** `figure` summed over the liabilities, or over everything else. */
  const totalOver = (liabilities: boolean, figure: (line: NetWorthLine) => number | null) =>
    sum(lines.flatMap((line) => ((accountKind(line.type) === "liability") === liabilities ? [figure(line) ?? 0] : [])));
  const assetsCents = totalOver(false, (line) => line.balanceCents);
  const debtCents = totalOver(true, (line) => line.balanceCents);
  const assetsChange = totalOver(false, (line) => line.changeCents);
  const debtChange = totalOver(true, (line) => line.changeCents);
  return {
    assetsCents,
    debtCents,
    netWorthCents: assetsCents - debtCents,
    accounts: lines,
    change: { assetsCents: assetsChange, debtCents: debtChange, netWorthCents: assetsChange - debtChange },
  };
}

/** A change in a balance of `kind`, or a total of them, for people; a liability going down is debt "paid down". */
export function changeLabel(kind: AccountKind, changeCents: number) {
  if (changeCents === 0) return "No change";
  const amount = formatCents(Math.abs(changeCents));
  if (kind === "liability") return changeCents < 0 ? `Paid down ${amount}` : `Owed ${amount} more`;
  return changeCents < 0 ? `Down ${amount}` : `Up ${amount}`;
}
