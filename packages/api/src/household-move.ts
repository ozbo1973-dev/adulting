import { schema } from "@adulting/database";
import { and, asc, eq, getTableColumns, inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { randomUUID } from "node:crypto";
import { HOUSEHOLD_SETTINGS } from "./household-settings";
import { allTables, foreignKeysOf, householdColumnOf, NOT_RECORDS, recordTables } from "./household-tables";
import { joiningTime, type Caller, type CallersHousehold } from "./households";
import { scheduleHouseholdReminders } from "./reminders";
import type { Writer } from "./writer";

const event = schema.calendarEvent;

// Copying a Household.

/** One table's part in a copy, worked out from the schema so that a new table of records is included unlisted. */
type CopyStep = {
  table: PgTable;
  /** Which of its rows are the Household's. */
  rowsOf: (householdId: string) => SQL;
  /** The property holding the row's own id, undefined with a composite key. */
  idKey: string | undefined;
  householdKey: string | undefined;
  /** Properties that reference another copied row, and so take the copy's id. */
  referenceKeys: string[];
  /** Properties that reference a person: in the copy, whatever someone did is the leaver's, as they're its only person. */
  personKeys: string[];
  /** The tables this one's references need copied first. */
  dependsOn: PgTable[];
  seq: PgColumn | undefined;
  /** Properties the database fills in, which an insert can't set: creation order, numbered afresh in the order copied. */
  generatedKeys: Set<string>;
};

// By name, as a foreign key's columns aren't the same objects as the table's.
const keyOf = (table: PgTable, column: PgColumn) => Object.entries(getTableColumns(table)).find(([, each]) => each.name === column.name)![0];

// Only records are copied: the copy's only person is the leaver, and Reminders and their sends stay with the original.
const householdTables = recordTables.map(({ table }) => table);
/** Tables owned through one that has the Household's id, as a Due Date's paid dates are. */
const ownedTables = allTables.filter(
  (table) =>
    !NOT_RECORDS.includes(table) &&
    !householdTables.includes(table) &&
    foreignKeysOf(table).some((fk) => householdTables.includes(fk.foreignTable)),
);
const copied = [...householdTables, ...ownedTables];

function stepFor(table: PgTable): CopyStep {
  const references = foreignKeysOf(table);
  const householdColumn = householdColumnOf(table);
  const columns = getTableColumns(table);
  const pairs = references.flatMap(({ columns: from, foreignColumns: to, foreignTable }) =>
    from.map((column, index) => ({ column, foreign: to[index]!, foreignTable })),
  );
  const referenceKeys = pairs.filter(({ foreign, foreignTable }) => copied.includes(foreignTable) && foreign.name === "id").map(({ column }) => keyOf(table, column));
  const personKeys = pairs.filter(({ foreignTable }) => foreignTable === schema.user).map(({ column }) => keyOf(table, column));

  function rowsOf(householdId: string): SQL {
    if (householdColumn) return eq(householdColumn, householdId);
    // Owned through its required reference to a table with the Household's id.
    const owner = pairs.find(({ column, foreign, foreignTable }) => householdTables.includes(foreignTable) && foreign.name === "id" && column.notNull)!;
    const ownerHousehold = householdColumnOf(owner.foreignTable)!;
    return inArray(owner.column, idsInHousehold(owner.foreign, ownerHousehold, householdId));
  }

  return {
    table,
    rowsOf,
    idKey: columns.id ? "id" : undefined,
    householdKey: householdColumn ? keyOf(table, householdColumn) : undefined,
    referenceKeys: [...new Set(referenceKeys)],
    personKeys,
    dependsOn: [...new Set(references.map(({ foreignTable }) => foreignTable))].filter((foreign) => foreign !== table && copied.includes(foreign)),
    seq: columns.seq as PgColumn | undefined,
    generatedKeys: new Set(Object.entries(columns).filter(([, column]) => column.generatedIdentity !== undefined).map(([key]) => key)),
  };
}

/** The ids of a table's rows in a Household, as a subquery. */
function idsInHousehold(id: PgColumn, householdColumn: PgColumn, householdId: string) {
  return sql`(select ${id} from ${id.table} where ${householdColumn} = ${householdId})`;
}

/** Puts steps in an order where each table's references are copied before it; a cycle would need deferred links. */
function inDependencyOrder(steps: CopyStep[]): CopyStep[] {
  const ordered: CopyStep[] = [];
  const remaining = [...steps];
  while (remaining.length > 0) {
    const next = remaining.findIndex(({ dependsOn }) => dependsOn.every((table) => ordered.some((step) => step.table === table)));
    if (next === -1) throw new Error("Household copy: the tables of records reference each other in a cycle");
    ordered.push(...remaining.splice(next, 1));
  }
  return ordered;
}

const COPY_STEPS = inDependencyOrder(copied.map(stepFor));

/** How many rows go in one insert, well inside Postgres's limit on a statement's parameters. */
const COPY_BATCH_SIZE = 500;

/**
 * Starts a new Household from a copy of `sourceId`'s settings and records in `tx`, each row with a new id and each
 * reference between them onto the copy, keeping their dates and creation order. A reference to anyone becomes one to
 * `userId`, as the copy has only them: an Appointment's lead times, whoever set them, are theirs in the copy, so it
 * keeps them. Answers the new Household and the copy of each row by original id.
 */
async function copyHousehold(tx: Writer, sourceId: string, userId: string) {
  const [source] = await tx.select().from(schema.household).where(eq(schema.household.id, sourceId));
  const settings = Object.fromEntries(HOUSEHOLD_SETTINGS.map((key) => [key, source![key]]));
  const copiedAt = joiningTime();
  const [created] = await tx
    .insert(schema.household)
    .values({ ...settings, copiedAt } as never)
    .returning({ id: schema.household.id });
  const householdId = created!.id;

  const copies = new Map<string, string>();
  for (const { table, rowsOf, idKey, householdKey, referenceKeys, personKeys, seq, generatedKeys } of COPY_STEPS) {
    const rows = (await tx
      .select()
      .from(table)
      .where(rowsOf(sourceId))
      .orderBy(...(seq ? [asc(seq)] : []))) as Record<string, unknown>[];
    const copiesOfRows = rows.map((row) => {
      const copy = Object.fromEntries(Object.entries(row).filter(([key]) => !generatedKeys.has(key)));
      if (idKey) {
        copy[idKey] = randomUUID();
        copies.set(row[idKey] as string, copy[idKey] as string);
      }
      if (householdKey) copy[householdKey] = householdId;
      for (const key of referenceKeys) if (row[key] !== null) copy[key] = copies.get(row[key] as string) ?? null;
      for (const key of personKeys) if (row[key] !== null) copy[key] = userId;
      return copy;
    });
    for (let start = 0; start < copiesOfRows.length; start += COPY_BATCH_SIZE) {
      await tx.insert(table).values(copiesOfRows.slice(start, start + COPY_BATCH_SIZE) as never);
    }
  }
  return { householdId, copiedAt, copies };
}

// Moving.

/** Takes the person out of a Household's Reminders: those they've had of it, and its sends still to come. */
async function withdrawRemindersOf(tx: Writer, { userId, householdId }: Caller) {
  await tx.delete(schema.reminder).where(and(eq(schema.reminder.userId, userId), eq(schema.reminder.householdId, householdId)));
  await tx
    .delete(schema.reminderDelivery)
    .where(and(eq(schema.reminderDelivery.userId, userId), eq(schema.reminderDelivery.householdId, householdId)));
}

/** Matches the person's Calendar Events of a Household's Appointments. */
function isTheirEventOf({ userId, householdId }: Caller) {
  return and(eq(event.userId, userId), inArray(event.appointmentId, idsInHousehold(schema.appointment.id, schema.appointment.householdId, householdId)))!;
}

/** Where a move takes someone: into another Household as a Partner, or into a copy of their own as its Owner. */
export type MoveTo = { join: string } | "own copy";

/**
 * Moves `userId` out of `from`, the Household they're in, locked and checked by the caller, in `tx`. Their Reminders
 * of it go either way. Joining another, they're a Partner of it, and their Calendar Events of the old one's
 * Appointments are deleted from their calendar; if they were its Owner, it's deleted. Into their own copy, they're its
 * Owner, and their Calendar Events move to their copies of those Appointments. Answers the Household they're now in.
 */
export async function moveMember(tx: Writer, userId: string, from: CallersHousehold, to: MoveTo): Promise<string> {
  const leaving = { userId, householdId: from.id };
  await withdrawRemindersOf(tx, leaving);

  let householdId: string;
  let role: schema.HouseholdRole;
  let joinedAt: Date;
  if (to === "own copy") {
    const copy = await copyHousehold(tx, from.id, userId);
    householdId = copy.householdId;
    role = "owner";
    // They join the copy as it's made, so get none of what was due before; that was theirs in the original.
    joinedAt = copy.copiedAt;
    // Each row stays, so nothing is deleted from their calendar.
    const theirEvents = await tx.select({ id: event.id, appointmentId: event.appointmentId }).from(event).where(isTheirEventOf(leaving));
    for (const { id, appointmentId } of theirEvents) {
      await tx.update(event).set({ appointmentId: copy.copies.get(appointmentId)! }).where(eq(event.id, id));
    }
  } else {
    householdId = to.join;
    role = "partner";
    joinedAt = joiningTime();
    // An event already deleted (a cancelled Appointment's) needs no write, and nothing else clears its row.
    await tx.delete(event).where(and(isTheirEventOf(leaving), eq(event.op, "delete"), eq(event.state, "done")));
    // The rest are deleted from their calendar. Each row stays, not wanted, until the provider has done that, and
    // outlives the Appointment, as nothing references it.
    await tx
      .update(event)
      .set({ wanted: false, op: "delete", state: "pending", revision: sql`${event.revision} + 1` })
      .where(isTheirEventOf(leaving));
  }

  await tx
    .update(schema.householdMember)
    .set({ householdId, role, joinedAt, createdAt: joinedAt })
    .where(eq(schema.householdMember.userId, userId));

  // An Owner joining elsewhere was its only person, as the caller checked, so their Household goes with its records:
  // only once they're out of it, as deleting it takes its people's memberships. A sole Owner leaving for their own copy
  // keeps the original, empty, on purpose: when Households are deleted is for the Administrator's work (ADR 0007).
  if (role === "partner" && from.role === "owner") await tx.delete(schema.household).where(eq(schema.household.id, from.id));

  // The sends due only from now on, for the person arriving. Withdrawing theirs took care of the Household left.
  await scheduleHouseholdReminders(tx, householdId);

  return householdId;
}
