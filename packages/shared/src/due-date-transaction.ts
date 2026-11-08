// The Transaction offered when a date of a Due Date is marked paid (ADR 0005): what its form is prefilled with.

import { accountKind, type AccountType } from "./account-types";

/** What a Due Date's offered Transaction is prefilled from: its title, amount, Autopay, Account and Category. */
export type DueDatePrefillSource = {
  title: string;
  amountCents: number | null;
  autopay: boolean;
  account: { id: string; type: AccountType } | null;
  /** An archived Category takes no new Transactions, so it isn't prefilled. */
  category: { id: string; archived: boolean } | null;
};

/**
 * The form of a Transaction offered for a paid date, as prefilled. Each blank (null) is the user's to fill in before
 * saving; all of it can be changed.
 */
export type TransactionPrefill = {
  date: string;
  amountCents: number | null;
  description: string;
  categoryId: string | null;
  /** The cash Account paid from. */
  accountId: string | null;
  /** The liability paid, for a card or loan payment. */
  liabilityAccountId: string | null;
};

/**
 * The Transaction offered for `date` of a Due Date, on `today`: described by its title, at its amount (blank without
 * one), and dated today, or `date` itself with Autopay, as it was paid then. Its Category unless that's archived or
 * unset. Its Account by kind: a cash Account is the one paid from; a liability is the one paid, paid from
 * `paidFromAccountId` (the cash Account of its latest linked Transaction, if any); any other, or none, prefills neither.
 */
export function dueDateTransactionPrefill(
  dueDate: DueDatePrefillSource,
  date: string,
  { today, paidFromAccountId }: { today: string; paidFromAccountId: string | null },
): TransactionPrefill {
  return {
    date: dueDate.autopay ? date : today,
    amountCents: dueDate.amountCents,
    description: dueDate.title,
    categoryId: dueDate.category && !dueDate.category.archived ? dueDate.category.id : null,
    ...accountsFor(dueDate.account, paidFromAccountId),
  };
}

/** The Accounts a Due Date's offered Transaction is prefilled with, by the kind of the Due Date's `account`. */
function accountsFor(
  account: DueDatePrefillSource["account"],
  paidFromAccountId: string | null,
): Pick<TransactionPrefill, "accountId" | "liabilityAccountId"> {
  const kind = account && accountKind(account.type);
  if (account && kind === "cash") return { accountId: account.id, liabilityAccountId: null };
  if (account && kind === "liability") return { accountId: paidFromAccountId, liabilityAccountId: account.id };
  return { accountId: null, liabilityAccountId: null };
}
