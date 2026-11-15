import { schema, type Database } from "@adulting/database";
import { addMonths, lastDayOf, netWorth, type NetWorth, type NetWorthAccount } from "@adulting/shared";
import type { NetWorthView } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere } from "./budget";

/**
 * The Household's net worth at the end of `month`, against the end of the month before, by `netWorth`: for
 * every Account in their Budget or, given a `collectionId`, one Collection's. A Collection that isn't
 * theirs has no Accounts in view.
 */
export async function getNetWorth(db: Database, householdId: string, { month, collectionId }: NetWorthView): Promise<NetWorth> {
  const accounts = await accountsWhere(
    db,
    householdId,
    collectionId === undefined ? undefined : eq(schema.account.collectionId, collectionId),
  );
  return monthNetWorth(
    await withSnapshotsUpTo(
      db,
      accounts.map(({ id, name, type }) => ({ id, name, type })),
      lastDayOf(month),
    ),
    month,
  );
}

/**
 * `accounts`' net worth at the end of `month`, against the end of the month before, by `netWorth`; each Account
 * with its snapshots up to the end of `month`.
 */
export function monthNetWorth(accounts: readonly NetWorthAccount[], month: string): NetWorth {
  return netWorth({ asOf: lastDayOf(month), since: lastDayOf(addMonths(month, -1)), accounts });
}
