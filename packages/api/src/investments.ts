import type { Database } from "@adulting/database";
import { investments, isInvestmentType, type Investments } from "@adulting/shared";
import type { InvestmentsView } from "@adulting/validation";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere } from "./budget";

/** The user's Investment, Retirement and Insurance Accounts' balances on `date`, by `investments`. */
export async function getInvestments(db: Database, userId: string, { date }: InvestmentsView): Promise<Investments> {
  const accounts = (await accountsWhere(db, userId)).flatMap(({ id, name, type }) =>
    isInvestmentType(type) ? [{ id, name, type }] : [],
  );
  return investments({ asOf: date, accounts: await withSnapshotsUpTo(db, accounts, date) });
}
