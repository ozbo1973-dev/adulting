import { schema, type Database } from "@adulting/database";
import { and, asc, eq, getTableColumns, inArray, is, isNull, gt, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable, type PgColumn } from "drizzle-orm/pg-core";
import { randomUUID } from "node:crypto";
import { scheduleAppointmentReminders } from "./appointment-reminders";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { householdOf, withdrawRemindersOf, type CallersHousehold } from "./households";
import type { InviteMail } from "./household-invites";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import type { Writer } from "./writer";

const event = schema.calendarEvent;
const invite = schema.householdInvite;

// Copying a Household.

/** Tables with a Household's rows that a copy leaves out: its people, its invites, and Reminders and their sends. */
const NOT_COPIED: PgTable[] = [schema.householdMember, schema.householdInvite, schema.reminder, schema.reminderDelivery];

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
  /** Properties that reference a person: the copy keeps only the one it's for. */
  personKeys: string[];
  /** The tables this one's references need copied first. */
  dependsOn: PgTable[];
  seq: PgColumn | undefined;
  /** Properties the database fills in, which an insert can't set: creation order, numbered afresh in the order copied. */
  generatedKeys: Set<string>;
};

const allTables = (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable));

function foreignKeysOf(table: PgTable) {
  return getTableConfig(table).foreignKeys.map((fk) => fk.reference());
}

function householdColumnOf(table: PgTable) {
  const { columns } = getTableConfig(table);
  const column = columns.find(({ name }) => name === "household_id");
  return column && foreignKeysOf(table).some((fk) => fk.foreignTable === schema.household) ? column : undefined;
}

// By name, as a foreign key's columns aren't the same objects as the table's.
const keyOf = (table: PgTable, column: PgColumn) => Object.entries(getTableColumns(table)).find(([, each]) => each.name === column.name)![0];

const householdTables = allTables.filter((table) => !NOT_COPIED.includes(table) && householdColumnOf(table));
/** Tables owned through one that has the Household's id, as a Due Date's paid dates are. */
const ownedTables = allTables.filter(
  (table) =>
    !NOT_COPIED.includes(table) &&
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
 * reference between them onto the copy, keeping their dates and creation order. A reference to someone other than
 * `userId` is cleared, as the copy has only them. Answers the new Household and the copy of each row by original id.
 */
async function copyHousehold(tx: Writer, sourceId: string, userId: string) {
  const [source] = await tx.select().from(schema.household).where(eq(schema.household.id, sourceId));
  // Every column but these is a setting, so a new one is copied unlisted.
  const settings = Object.fromEntries(Object.entries(source!).filter(([key]) => !["id", "createdAt", "updatedAt"].includes(key)));
  const [created] = await tx
    .insert(schema.household)
    // Stamped here, not by the database, as it's the clock Reminders' send times are worked out on.
    .values({ ...settings, copiedAt: new Date() } as never)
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
      for (const key of personKeys) if (row[key] !== userId) copy[key] = null;
      return copy;
    });
    for (let start = 0; start < copiesOfRows.length; start += COPY_BATCH_SIZE) {
      await tx.insert(table).values(copiesOfRows.slice(start, start + COPY_BATCH_SIZE) as never);
    }
  }
  return { householdId, copies };
}

// Leaving.

/**
 * Takes `userId` out of the Household they're in, locked by the caller, into a new one of their own holding a copy of
 * its records: they're its Owner, their Calendar Events move to their copies of those Appointments, and their sends
 * and Reminders of the old one go. A Calendar Event of theirs keeps its row, so nothing is deleted from their calendar.
 */
async function departFrom(tx: Writer, userId: string, own: CallersHousehold) {
  const { householdId, copies } = await copyHousehold(tx, own.id, userId);

  await withdrawRemindersOf(tx, userId, own.id);

  const theirEvents = await tx
    .select({ id: event.id, appointmentId: event.appointmentId })
    .from(event)
    .where(
      and(
        eq(event.userId, userId),
        inArray(event.appointmentId, tx.select({ id: schema.appointment.id }).from(schema.appointment).where(eq(schema.appointment.householdId, own.id))),
      ),
    );
  for (const { id, appointmentId } of theirEvents) {
    await tx.update(event).set({ appointmentId: copies.get(appointmentId)! }).where(eq(event.id, id));
  }

  // Stamped here, not by the database, as it's the clock Reminders' send times are worked out on.
  await tx
    .update(schema.householdMember)
    .set({ householdId, role: "owner", createdAt: new Date() })
    .where(eq(schema.householdMember.userId, userId));

  // The sends due only from now on, as they're the new Household's only person.
  await scheduleAppointmentReminders(tx, householdId, "all");
  await scheduleMaintenanceReminders(tx, householdId, "all", { reading: false });
  await scheduleDueDateReminders(tx, householdId, "all");

  return householdId;
}

async function lockHousehold(tx: Writer, householdId: string) {
  await tx.select({ id: schema.household.id }).from(schema.household).where(eq(schema.household.id, householdId)).for("update");
}

export type LeaveFailure = { error: "not_found" } | { error: "has_partners" };

/** The user leaves the Household they're in, keeping a copy of its records. The Owner can only once no Partners remain. */
export async function leaveHousehold(db: Database, userId: string, { id }: Pick<CallersHousehold, "id">): Promise<{ left: true; householdId: string } | LeaveFailure> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, id);
    const current = await householdOf(tx, userId);
    // Already gone since the request began, as a second click of Leave would find.
    if (!current || current.id !== id) return { error: "not_found" } as const;
    if (current.role === "owner") {
      const people = await tx.select({ userId: schema.householdMember.userId }).from(schema.householdMember).where(eq(schema.householdMember.householdId, id));
      if (people.length > 1) return { error: "has_partners" } as const;
      // Nobody is left to run this Household, so its invites can't let anyone in.
      await tx
        .update(invite)
        .set({ cancelledAt: new Date() })
        .where(and(eq(invite.householdId, id), isNull(invite.acceptedAt), isNull(invite.cancelledAt), gt(invite.expiresAt, new Date())));
    }
    return { left: true, householdId: await departFrom(tx, userId, current) } as const;
  });
}

export type RemoveFailure = { error: "not_found" };

/** Tells `email` they've been removed and that they now have their own Household. */
async function sendRemovedEmail(mail: InviteMail, email: string, ownerName: string) {
  const text = `${ownerName} removed you from their Household on Adulting.\n\nYou now have your own Household, with a copy of the records as they stood when you were removed. Sign in to carry on:\n\n${mail.appUrl}\n`;
  try {
    await mail.sendEmail({ to: email, subject: `${ownerName} removed you from their Adulting Household`, text });
  } catch (error) {
    // They're removed either way; the next time they sign in, their own Household is what they see.
    console.error("Couldn't email a removed Partner", error);
  }
}

/** The Owner removes a Partner from their Household, the Partner keeping a copy of its records, and tells them by email. */
export async function removePartner(
  db: Database,
  owner: { userId: string; name: string; householdId: string },
  partnerId: string,
  mail: InviteMail | undefined,
): Promise<{ removed: true } | RemoveFailure> {
  const email = await db.transaction(async (tx) => {
    await lockHousehold(tx, owner.householdId);
    const ownersNow = await householdOf(tx, owner.userId);
    if (ownersNow?.id !== owner.householdId || ownersNow.role !== "owner") return undefined;
    const partner = await householdOf(tx, partnerId);
    if (partner?.id !== owner.householdId || partner.role !== "partner") return undefined;
    await departFrom(tx, partnerId, partner);
    const [row] = await tx.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, partnerId));
    return row!.email;
  });
  if (email === undefined) return { error: "not_found" };
  if (mail) await sendRemovedEmail(mail, email, owner.name);
  return { removed: true };
}
