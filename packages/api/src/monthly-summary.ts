import { schema, type Database } from "@adulting/database";
import { balanceAsOf, isCashAccount, monthlySummary, type MonthlySummary, type SummaryAccount } from "@adulting/shared";
import type { BudgetMonthView } from "@adulting/validation";
import { and, eq, gte, inArray, lt, or } from "drizzle-orm";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere, type BudgetFailure } from "./budget";
import { findMonth } from "./budget-months";
import { monthRange } from "./list-filters";

/**
 * One of the Household's Budget Months summed up by `monthlySummary`, for their whole Budget or, given a
 * `collectionId`, one Collection's cash Accounts. A Collection that isn't theirs has no Accounts in view.
 */
export async function getMonthlySummary(
  db: Database,
  householdId: string,
  month: string,
  { collectionId }: BudgetMonthView = {},
): Promise<MonthlySummary | BudgetFailure> {
  if (!(await findMonth(db, householdId, month))) return { error: "not_found" };
  const { from: first, until } = monthRange(month);
  const cash = (
    await accountsWhere(db, householdId, collectionId === undefined ? undefined : eq(schema.account.collectionId, collectionId))
  ).filter((account) => isCashAccount(account.type));
  const ids = cash.map((account) => account.id);
  if (ids.length === 0) return monthlySummary({ month, accounts: [], transactions: [], transfers: [] });

  const accounts: SummaryAccount[] = await withSnapshotsUpTo(
    db,
    cash.map(({ id, name }) => ({ id, name })),
    first,
  );

  // A starting balance carried forward from an older snapshot needs everything that moved since it.
  const since = accounts
    .map((account) => balanceAsOf(account.snapshots, first)?.date ?? first)
    .reduce((earliest, date) => (date < earliest ? date : earliest), first);

  const transactions = await db
    .select({
      accountId: schema.transaction.accountId,
      date: schema.transaction.date,
      amountCents: schema.transaction.amountCents,
      type: schema.category.type,
    })
    .from(schema.transaction)
    .innerJoin(schema.category, eq(schema.category.id, schema.transaction.categoryId))
    .where(
      and(
        inArray(schema.transaction.accountId, ids),
        gte(schema.transaction.date, since),
        lt(schema.transaction.date, until),
      ),
    );
  const transfers = await db
    .select({
      fromAccountId: schema.transfer.fromAccountId,
      toAccountId: schema.transfer.toAccountId,
      date: schema.transfer.date,
      amountCents: schema.transfer.amountCents,
    })
    .from(schema.transfer)
    .where(
      and(
        or(inArray(schema.transfer.fromAccountId, ids), inArray(schema.transfer.toAccountId, ids)),
        gte(schema.transfer.date, since),
        lt(schema.transfer.date, until),
      ),
    );

  return monthlySummary({ month, accounts, transactions, transfers });
}
