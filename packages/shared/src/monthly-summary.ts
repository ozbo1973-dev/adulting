// A Budget Month's summary, for the whole Budget or one Collection (ADR 0001): its cash Accounts'
// starting balance, the month's income, expenses and Transfers, and the ending balance they lead to.
import { balanceAsOf, type DatedBalance } from "./balance-as-of";
import { addMonths, monthOf } from "./budget-month";
import type { CategoryType } from "./category-types";

/** A cash Account in view, with its Balance Snapshots in any order. */
export type SummaryAccount = { id: string; name: string; snapshots: readonly DatedBalance[] };

/** A Transaction in positive cents; its Category's type says which way the money went. */
export type SummaryTransaction = { accountId: string; date: string; amountCents: number; type: CategoryType };

/** A Transfer in positive cents, from a cash Account to any other Account. */
export type SummaryTransfer = { fromAccountId: string; toAccountId: string; date: string; amountCents: number };

export type MonthlySummary = {
  /** What the Accounts with a starting balance add up to; null when none has one. */
  startingCents: number | null;
  /**
   * Each Account in view, in the order given; one with no snapshot by the 1st has no starting balance, and
   * so isn't in the starting or ending balance, though its Transactions are in the month's income and expenses.
   * `startingBaseline` says its starting balance comes from the user's Baseline balance.
   */
  accounts: { id: string; name: string; startingCents: number | null; startingBaseline: boolean }[];
  incomeCents: number;
  expenseCents: number;
  /** Income minus expenses. */
  savingsCents: number;
  transfersInCents: number;
  transfersOutCents: number;
  /** Transfers in minus Transfers out. */
  netTransfersCents: number;
  /**
   * Start + income − expenses + net Transfers, over the Accounts with a starting balance (so, when every
   * Account in view has one, of the figures above); null when none has one.
   */
  endingCents: number | null;
};

function total(rows: readonly { amountCents: number }[]) {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

/**
 * The month's figures for the cash Accounts in view. Only Transactions in those Accounts count, and a
 * Transfer counts only when it crosses the edge of them: between two Accounts in view it nets out, and
 * one into an Account out of view (another Collection's, or a non-cash one such as an investment) is
 * money out.
 *
 * An Account's starting balance is its latest snapshot on or before the 1st when that is dated since last
 * month's 1st, and otherwise last month's ending balance. That chain begins at the first 1st on or after
 * the snapshot, so it comes to the snapshot plus whatever moved in and out of the Account since that 1st.
 * `transactions` and `transfers` must cover those dates; any others are ignored.
 */
export function monthlySummary({
  month,
  accounts,
  transactions,
  transfers,
}: {
  /** The Budget Month, "YYYY-MM". */
  month: string;
  /** The cash Accounts in view: the whole Budget's, or one Collection's. */
  accounts: readonly SummaryAccount[];
  transactions: readonly SummaryTransaction[];
  transfers: readonly SummaryTransfer[];
}): MonthlySummary {
  const first = `${month}-01`;
  const next = `${addMonths(month, 1)}-01`;
  const dated = (from: string, until: string) => (row: { date: string }) => from <= row.date && row.date < until;

  /** How much one Account's balance changed, as far as its Transactions and Transfers say, between two dates. */
  function balanceChange(accountId: string, from: string, until: string) {
    const during = dated(from, until);
    const own = transactions.filter((transaction) => transaction.accountId === accountId && during(transaction));
    const ownTransfers = transfers.filter(
      (transfer) => during(transfer) && (transfer.toAccountId === accountId || transfer.fromAccountId === accountId),
    );
    return (
      total(own.filter((transaction) => transaction.type === "income")) -
      total(own.filter((transaction) => transaction.type === "expense")) +
      total(ownTransfers.filter((transfer) => transfer.toAccountId === accountId)) -
      total(ownTransfers.filter((transfer) => transfer.fromAccountId === accountId))
    );
  }

  function startingBalance({ id, name, snapshots }: SummaryAccount) {
    const latest = balanceAsOf(snapshots, first);
    if (!latest) return { id, name, startingCents: null, startingBaseline: false };
    const chainStart = latest.date.endsWith("-01") ? latest.date : `${addMonths(monthOf(latest.date), 1)}-01`;
    const startingCents = latest.amountCents + balanceChange(id, chainStart, first);
    return { id, name, startingCents, startingBaseline: latest.baseline === true };
  }

  const starts = accounts.map(startingBalance);
  const known = starts.flatMap(({ id, startingCents }) => (startingCents === null ? [] : [{ id, startingCents }]));
  const sum = (cents: number[]) => cents.reduce((subtotal, each) => subtotal + each, 0);
  const startingCents = known.length === 0 ? null : sum(known.map((account) => account.startingCents));
  // Each Account ends where its own money went, so Transfers between two of them cancel out.
  const endingCents =
    known.length === 0 ? null : sum(known.map((account) => account.startingCents + balanceChange(account.id, first, next)));

  const inView = new Set(accounts.map((account) => account.id));
  const inMonth = dated(first, next);
  const monthTransactions = transactions.filter((transaction) => inMonth(transaction) && inView.has(transaction.accountId));
  const incomeCents = total(monthTransactions.filter((transaction) => transaction.type === "income"));
  const expenseCents = total(monthTransactions.filter((transaction) => transaction.type === "expense"));
  const savingsCents = incomeCents - expenseCents;

  const monthTransfers = transfers.filter(inMonth);
  const transfersInCents = total(monthTransfers.filter((t) => inView.has(t.toAccountId) && !inView.has(t.fromAccountId)));
  const transfersOutCents = total(monthTransfers.filter((t) => inView.has(t.fromAccountId) && !inView.has(t.toAccountId)));
  const netTransfersCents = transfersInCents - transfersOutCents;

  return {
    startingCents,
    accounts: starts,
    incomeCents,
    expenseCents,
    savingsCents,
    transfersInCents,
    transfersOutCents,
    netTransfersCents,
    endingCents,
  };
}
