import { schema, type Database } from "@adulting/database";
import { accountKind } from "@adulting/shared";
import type { BalanceSnapshotCreate, BalanceSnapshotUpdate } from "@adulting/validation";
import { and, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { accountsWhere, unlessTaken, type Account, type BudgetFailure } from "./budget";
import { isId } from "./id-param";

/**
 * A balance for an Account as of a date ("YYYY-MM-DD"), in cents; a liability's is the positive amount owed.
 * `baseline` marks one of the Baseline's Dec 31 balances, which changes only with the Baseline.
 */
export type BalanceSnapshot = { id: string; accountId: string; date: string; amountCents: number; baseline: boolean };

/** An Account with its Balance Snapshots, newest first. */
export type AccountWithSnapshots = Account & { snapshots: BalanceSnapshot[] };

const snapshotColumns = {
  id: schema.balanceSnapshot.id,
  accountId: schema.balanceSnapshot.accountId,
  date: schema.balanceSnapshot.date,
  amountCents: schema.balanceSnapshot.amountCents,
  baseline: sql<boolean>`${schema.balanceSnapshot.baselineId} is not null`.mapWith(Boolean),
};

/** `accounts`, each with its Balance Snapshots dated on or before `date`, in any order. */
export async function withSnapshotsUpTo<A extends { id: string }>(db: Database, accounts: readonly A[], date: string) {
  const ids = accounts.map((account) => account.id);
  const snapshots =
    ids.length === 0
      ? []
      : await db
          .select(snapshotColumns)
          .from(schema.balanceSnapshot)
          .where(and(inArray(schema.balanceSnapshot.accountId, ids), lte(schema.balanceSnapshot.date, date)));
  return accounts.map((account) => ({
    ...account,
    snapshots: snapshots.filter((snapshot) => snapshot.accountId === account.id),
  }));
}

function ownSnapshot(householdId: string, id: string) {
  return and(eq(schema.balanceSnapshot.id, id), eq(schema.balanceSnapshot.householdId, householdId));
}

/** One of the Household's Accounts, or undefined if they have no such Account. */
async function ownAccount(db: Database, householdId: string, id: string) {
  const [row] = await accountsWhere(db, householdId, eq(schema.account.id, id));
  return row;
}

/** Why a snapshot can't go on `account`, if it can't: a liability's balance is a positive amount owed. */
function amountRefused(account: Account, amountCents: number): BudgetFailure | undefined {
  if (accountKind(account.type) === "liability" && amountCents < 0) return { error: "negative_amount_owed" };
  return undefined;
}

/** The unique key that keeps an Account to one snapshot per date. */
export const ONE_PER_DATE = "balance_snapshot_account_id_date_unique";

/** Runs a write that may hit ONE_PER_DATE, which reports as `snapshot_date_taken`. */
function onePerDate<T>(write: () => Promise<T>): Promise<T | BudgetFailure> {
  return unlessTaken(ONE_PER_DATE, { error: "snapshot_date_taken" }, write);
}

/** One of the Household's Accounts with its Balance Snapshots, or undefined if they have no such Account. */
export async function getAccount(db: Database, householdId: string, id: string): Promise<AccountWithSnapshots | undefined> {
  if (!isId(id)) return undefined;
  const [account] = await accountsWhere(db, householdId, eq(schema.account.id, id));
  if (!account) return undefined;
  const snapshots = await db
    .select(snapshotColumns)
    .from(schema.balanceSnapshot)
    .where(eq(schema.balanceSnapshot.accountId, id))
    .orderBy(desc(schema.balanceSnapshot.date));
  return { ...account, snapshots };
}

/** Records a balance for one of the Household's Accounts; an Account has at most one per date. */
export async function createBalanceSnapshot(
  db: Database,
  householdId: string,
  input: BalanceSnapshotCreate,
): Promise<BalanceSnapshot | BudgetFailure> {
  const account = await ownAccount(db, householdId, input.accountId);
  if (!account) return { error: "account_not_found" };
  const refused = amountRefused(account, input.amountCents);
  if (refused) return refused;
  return onePerDate(async () => {
    const [row] = await db
      .insert(schema.balanceSnapshot)
      .values({ householdId, ...input })
      .returning(snapshotColumns);
    return row!;
  });
}

/** Saves the changes in `update` to one of the Household's snapshots; a new `accountId` moves it to that Account. */
export async function updateBalanceSnapshot(
  db: Database,
  householdId: string,
  id: string,
  update: BalanceSnapshotUpdate,
): Promise<BalanceSnapshot | BudgetFailure> {
  const [current] = await db.select(snapshotColumns).from(schema.balanceSnapshot).where(ownSnapshot(householdId, id));
  if (!current) return { error: "not_found" };
  if (current.baseline) return { error: "baseline_balance" };
  const changed = { ...current, ...update };
  const account = await ownAccount(db, householdId, changed.accountId);
  if (!account) return { error: update.accountId === undefined ? "not_found" : "account_not_found" };
  if (Object.keys(update).length === 0) return current;
  const refused = amountRefused(account, changed.amountCents);
  if (refused) return refused;
  return onePerDate(async () => {
    const [row] = await db
      .update(schema.balanceSnapshot)
      .set(update)
      .where(ownSnapshot(householdId, id))
      .returning(snapshotColumns);
    return row ?? ({ error: "not_found" } as const);
  });
}

export async function deleteBalanceSnapshot(
  db: Database,
  householdId: string,
  id: string,
): Promise<{ deleted: true } | BudgetFailure> {
  const [baseline] = await db
    .select({ id: schema.balanceSnapshot.id })
    .from(schema.balanceSnapshot)
    .where(and(ownSnapshot(householdId, id), isNotNull(schema.balanceSnapshot.baselineId)));
  // A Baseline balance changes only with the Baseline.
  if (baseline) return { error: "baseline_balance" };
  const deleted = await db
    .delete(schema.balanceSnapshot)
    .where(ownSnapshot(householdId, id))
    .returning({ id: schema.balanceSnapshot.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}
