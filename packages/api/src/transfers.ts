import { schema, type Database } from "@adulting/database";
import { isCashAccount } from "@adulting/shared";
import type { TransferCreate, TransferFilter, TransferUpdate } from "@adulting/validation";
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import type { BudgetFailure } from "./budget";
import { containing, monthRange } from "./transactions";

/**
 * Money moved from one of the user's cash Accounts to another of their Accounts on a calendar date
 * ("YYYY-MM-DD"), in positive cents. Never income or expense, and never changes a balance (ADR 0001).
 */
export type Transfer = {
  id: string;
  date: string;
  amountCents: number;
  /** Empty when the user gave none. */
  description: string;
  fromAccountId: string;
  toAccountId: string;
};

const transferColumns = {
  id: schema.transfer.id,
  date: schema.transfer.date,
  amountCents: schema.transfer.amountCents,
  description: schema.transfer.description,
  fromAccountId: schema.transfer.fromAccountId,
  toAccountId: schema.transfer.toAccountId,
};

function ownTransfer(userId: string, id: string) {
  return and(eq(schema.transfer.id, id), eq(schema.transfer.userId, userId));
}

/** The user's Transfers matching every filter given, newest first and, within a day, last added first. */
export function listTransfers(db: Database, userId: string, filter: TransferFilter = {}): Promise<Transfer[]> {
  const { month, accountId, collectionId, q } = filter;
  const range = month === undefined ? undefined : monthRange(month);
  const collectionAccounts =
    collectionId === undefined
      ? undefined
      : db
          .select({ id: schema.account.id })
          .from(schema.account)
          .where(and(eq(schema.account.collectionId, collectionId), eq(schema.account.userId, userId)));
  return db
    .select(transferColumns)
    .from(schema.transfer)
    .where(
      and(
        eq(schema.transfer.userId, userId),
        range && gte(schema.transfer.date, range.from),
        range && lt(schema.transfer.date, range.until),
        // An Account or Collection matches a Transfer at either end.
        accountId === undefined
          ? undefined
          : or(eq(schema.transfer.fromAccountId, accountId), eq(schema.transfer.toAccountId, accountId)),
        collectionAccounts &&
          or(inArray(schema.transfer.fromAccountId, collectionAccounts), inArray(schema.transfer.toAccountId, collectionAccounts)),
        q ? ilike(schema.transfer.description, containing(q)) : undefined,
      ),
    )
    .orderBy(desc(schema.transfer.date), desc(schema.transfer.seq));
}

/** How many of the user's Transfers left, or went to, the Account `accountId`. */
export async function transfersUsingAccount(db: Database, userId: string, accountId: string) {
  const [row] = await db
    .select({
      from: sql<number>`count(*) filter (where ${schema.transfer.fromAccountId} = ${accountId})`.mapWith(Number),
      to: sql<number>`count(*) filter (where ${schema.transfer.toAccountId} = ${accountId})`.mapWith(Number),
    })
    .from(schema.transfer)
    .where(eq(schema.transfer.userId, userId));
  return row ?? { from: 0, to: 0 };
}

/** Why a Transfer between these Accounts can't be recorded for the user, if it can't. */
async function refusal(
  db: Database,
  userId: string,
  { fromAccountId, toAccountId }: Pick<Transfer, "fromAccountId" | "toAccountId">,
): Promise<BudgetFailure | undefined> {
  const accounts = await db
    .select({ id: schema.account.id, type: schema.account.type })
    .from(schema.account)
    .where(and(inArray(schema.account.id, [fromAccountId, toAccountId]), eq(schema.account.userId, userId)));
  const from = accounts.find((account) => account.id === fromAccountId);
  if (!from || !accounts.some((account) => account.id === toAccountId)) return { error: "account_not_found" };
  if (!isCashAccount(from.type)) return { error: "transfer_not_from_cash" };
  if (fromAccountId === toAccountId) return { error: "transfer_to_same_account" };
  return undefined;
}

/** Records a Transfer from one of the user's cash Accounts to another of their Accounts. */
export async function createTransfer(db: Database, userId: string, input: TransferCreate): Promise<Transfer | BudgetFailure> {
  const refused = await refusal(db, userId, input);
  if (refused) return refused;
  const [row] = await db
    .insert(schema.transfer)
    .values({ userId, ...input })
    .returning(transferColumns);
  return row!;
}

/** Saves the changes in `update` to one of the user's Transfers; the result must still be one that could be recorded. */
export async function updateTransfer(
  db: Database,
  userId: string,
  id: string,
  update: TransferUpdate,
): Promise<Transfer | BudgetFailure> {
  const [current] = await db.select(transferColumns).from(schema.transfer).where(ownTransfer(userId, id));
  if (!current) return { error: "not_found" };
  if (Object.keys(update).length === 0) return current;
  const refused = await refusal(db, userId, { ...current, ...update });
  if (refused) return refused;
  const [row] = await db.update(schema.transfer).set(update).where(ownTransfer(userId, id)).returning(transferColumns);
  return row ?? { error: "not_found" };
}

export async function deleteTransfer(db: Database, userId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db.delete(schema.transfer).where(ownTransfer(userId, id)).returning({ id: schema.transfer.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}
