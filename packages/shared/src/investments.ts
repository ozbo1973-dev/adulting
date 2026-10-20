// The Retirement and Investments view over Investment, Retirement and Insurance Accounts: their balances
// from Balance Snapshots alone (ADR 0001), as the user entered them, never live prices.
import type { AccountType } from "./account-types";
import { balanceAsOf, type DatedBalance } from "./balance-as-of";

/** The Account types in view, in the order shown. */
export const INVESTMENT_TYPES = ["investment", "retirement", "insurance"] as const satisfies readonly AccountType[];

export type InvestmentType = (typeof INVESTMENT_TYPES)[number];

export function isInvestmentType(type: AccountType): type is InvestmentType {
  return (INVESTMENT_TYPES as readonly AccountType[]).includes(type);
}

/** An Account in view, with its Balance Snapshots in any order. */
export type InvestmentAccount = { id: string; name: string; type: InvestmentType; snapshots: readonly DatedBalance[] };

export type InvestmentLine = {
  id: string;
  name: string;
  type: InvestmentType;
  /** Its latest snapshot on or before `asOf`, and that snapshot's date; null when it has none yet. */
  balanceCents: number | null;
  date: string | null;
  /** Whether that snapshot is a Baseline balance, entered by the user. */
  baseline: boolean;
  /** The date of the snapshot before that one; null when it has no earlier snapshot. */
  previousDate: string | null;
  /** Whether the snapshot before is a Baseline balance. */
  previousBaseline: boolean;
  /** How much the balance moved between those two snapshots; null without both. */
  changeCents: number | null;
};

export type InvestmentTypeTotal = {
  type: InvestmentType;
  /** The sum of its Accounts' balances. */
  totalCents: number;
  /** The sum of its Accounts' changes; null when none of them has an earlier snapshot to change from. */
  changeCents: number | null;
  /** Its Accounts, in the order given. */
  accounts: InvestmentLine[];
};

export type Investments = {
  /** Every type's total. */
  totalCents: number;
  /** Every type's change; null when no Account has an earlier snapshot to change from. */
  changeCents: number | null;
  /** Each type in view, in `INVESTMENT_TYPES` order, even with no Accounts. */
  types: InvestmentTypeTotal[];
};

function sum(cents: number[]) {
  return cents.reduce((total, each) => total + each, 0);
}

/** The sum of the changes there are, or null with none: no change to show isn't "no change". */
function sumOfChanges(changes: (number | null)[]) {
  const known = changes.filter((change) => change !== null);
  return known.length === 0 ? null : sum(known);
}

/**
 * The Accounts' balances on `asOf` ("YYYY-MM-DD") and how each moved between its latest snapshot and the one
 * before, totalled by type and overall. Snapshots come when the user enters them, so each Account's change
 * spans its own two dates.
 */
export function investments({ asOf, accounts }: { asOf: string; accounts: readonly InvestmentAccount[] }): Investments {
  const lines = accounts.map(({ id, name, type, snapshots }): InvestmentLine => {
    const latest = balanceAsOf(snapshots, asOf);
    if (!latest) {
      return { id, name, type, balanceCents: null, date: null, baseline: false, previousDate: null, previousBaseline: false, changeCents: null };
    }
    // One balance per Account per date, so the latest snapshot dated before it is the one before.
    const previous = balanceAsOf(
      snapshots.filter((snapshot) => snapshot.date < latest.date),
      latest.date,
    );
    return {
      id,
      name,
      type,
      balanceCents: latest.amountCents,
      date: latest.date,
      baseline: latest.baseline === true,
      previousDate: previous?.date ?? null,
      previousBaseline: previous?.baseline === true,
      changeCents: previous ? latest.amountCents - previous.amountCents : null,
    };
  });
  const types = INVESTMENT_TYPES.map((type): InvestmentTypeTotal => {
    const ofType = lines.filter((line) => line.type === type);
    return {
      type,
      totalCents: sum(ofType.map((line) => line.balanceCents ?? 0)),
      changeCents: sumOfChanges(ofType.map((line) => line.changeCents)),
      accounts: ofType,
    };
  });
  return {
    totalCents: sum(types.map((each) => each.totalCents)),
    changeCents: sumOfChanges(types.map((each) => each.changeCents)),
    types,
  };
}
