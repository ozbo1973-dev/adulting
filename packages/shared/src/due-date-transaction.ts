// The Transaction offered when a date of a Due Date is marked paid (ADR 0005).

import { accountKind, type AccountType } from "./account-types";

export type DueDatePrefillSource = {
  title: string;
  amountCents: number | null;
  autopay: boolean;
  account: { id: string; type: AccountType } | null;
  /** An archived Category takes no new Transactions, so it isn't prefilled. */
  category: { id: string; archived: boolean } | null;
};

/** Each blank (null) is the user's to fill in before saving; all of it can be changed. */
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
 * Dated `date` itself with Autopay, as it was paid then. `paidFromAccountId` is the cash Account of the Due Date's
 * latest linked Transaction, if any.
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

function accountsFor(
  account: DueDatePrefillSource["account"],
  paidFromAccountId: string | null,
): Pick<TransactionPrefill, "accountId" | "liabilityAccountId"> {
  const kind = account && accountKind(account.type);
  if (account && kind === "cash") return { accountId: account.id, liabilityAccountId: null };
  if (account && kind === "liability") return { accountId: paidFromAccountId, liabilityAccountId: account.id };
  return { accountId: null, liabilityAccountId: null };
}
