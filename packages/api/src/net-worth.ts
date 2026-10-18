import { schema, type Database } from "@adulting/database";
import { addMonths, lastDayOf, netWorth, type NetWorth } from "@adulting/shared";
import type { NetWorthView } from "@adulting/validation";
import { and, eq, inArray, lte } from "drizzle-orm";
import { accountsWhere } from "./budget";

/**
 * The user's net worth at the end of `month`, against the end of the month before, by `netWorth`: for
 * every Account in their Budget or, given a `collectionId`, one Collection's. A Collection that isn't
 * theirs has no Accounts in view.
 */
export async function getNetWorth(db: Database, userId: string, { month, collectionId }: NetWorthView): Promise<NetWorth> {
  const asOf = lastDayOf(month);
  const since = lastDayOf(addMonths(month, -1));
  const accounts = await accountsWhere(
    db,
    userId,
    collectionId === undefined ? undefined : eq(schema.account.collectionId, collectionId),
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
          .where(and(inArray(schema.balanceSnapshot.accountId, ids), lte(schema.balanceSnapshot.date, asOf)));

  return netWorth({
    asOf,
    since,
    accounts: accounts.map(({ id, name, type }) => ({
      id,
      name,
      type,
      snapshots: snapshots.filter((snapshot) => snapshot.accountId === id),
    })),
  });
}
