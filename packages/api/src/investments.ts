import { schema, type Database } from "@adulting/database";
import { investments, isInvestmentType, type Investments } from "@adulting/shared";
import type { InvestmentsView } from "@adulting/validation";
import { and, inArray, lte } from "drizzle-orm";
import { accountsWhere } from "./budget";

/** The user's Investment, Retirement and Insurance Accounts' balances on `date`, by `investments`. */
export async function getInvestments(db: Database, userId: string, { date }: InvestmentsView): Promise<Investments> {
  const accounts = (await accountsWhere(db, userId)).flatMap(({ id, name, type }) =>
    isInvestmentType(type) ? [{ id, name, type }] : [],
  );
  const ids = accounts.map((account) => account.id);
  const snapshots =
    ids.length === 0
      ? []
      : await db
          .select({
            accountId: schema.balanceSnapshot.accountId,
            date: schema.balanceSnapshot.date,
            amountCents: schema.balanceSnapshot.amountCents,
          })
          .from(schema.balanceSnapshot)
          .where(and(inArray(schema.balanceSnapshot.accountId, ids), lte(schema.balanceSnapshot.date, date)));

  return investments({
    asOf: date,
    accounts: accounts.map((account) => ({
      ...account,
      snapshots: snapshots.filter((snapshot) => snapshot.accountId === account.id),
    })),
  });
}
