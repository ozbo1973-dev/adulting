import { schema, type Database } from "@adulting/database";
import type { CalendarChoice } from "@adulting/validation";
import { and, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import type { Writer } from "./writer";

// Keeps each Appointment's calendar event in step with it, one way, on whichever provider its calendar is on.

const event = schema.calendarEvent;

/** What an Appointment's calendar event says. */
export type CalendarEventBody = {
  summary: string;
  description: string | null;
  location: string | null;
  start: Date;
  end: Date;
  /** The IANA time zone the Appointment was made in, which the provider shows the event's times in. */
  timeZone: string;
};

/**
 * Where an event is: a user's calendar on one of their Connected Accounts. `idempotencyKey` is sent with every write
 * of it; `providerEventId` is the provider's id for it, null until it's added.
 */
export type CalendarEventTarget = {
  userId: string;
  accountId: string;
  calendarId: string;
  idempotencyKey: string;
  providerEventId: string | null;
};

/** How a provider answered a write: carried out, failed for now, or refused the account's tokens. */
export type CalendarWriteOutcome = "done" | "failed" | "reconnect";

/**
 * A calendar provider, e.g. Google. Writes are idempotent by `target.idempotencyKey`: repeating one, after a lost
 * answer or a failure, leaves the one event.
 */
export type CalendarProvider = {
  /** Whether a Connected Account was granted what writing events to its calendars needs. */
  canWrite(account: { scope: string | null }): boolean;
  /** Puts the event in step with `body`, adding it, or bringing it back if it was deleted; done, with its id. */
  upsertEvent(
    target: CalendarEventTarget,
    body: CalendarEventBody,
  ): Promise<{ outcome: "done"; providerEventId: string } | { outcome: Exclude<CalendarWriteOutcome, "done"> }>;
  /** Deletes the event; one already gone, or never added, counts as deleted. */
  deleteEvent(target: CalendarEventTarget): Promise<CalendarWriteOutcome>;
};

/** The providers calendar events can be written to, by Better Auth provider id, e.g. `{ google }`. */
export type CalendarProviders = Partial<Record<string, CalendarProvider>>;

/**
 * Where an Appointment's event is, and how it stands: "added", or "removed" from the calendar while it's cancelled;
 * "pending" while a write is under way, "failed" to retry, or "reconnect" once the account's tokens are refused.
 */
export type AppointmentCalendar = CalendarChoice & {
  status: "added" | "removed" | "pending" | "failed" | "reconnect";
  /** Whose calendar it's on: only they can reconnect its account, move it or take it off. */
  owner: { name: string; isCaller: boolean };
};

/** The columns an Appointment's calendar is read from, left-joined on `wantedEventOf` and `eventOwnerOf`; null with no such row. */
export const appointmentCalendarColumns = {
  accountId: event.accountId,
  calendarId: event.calendarId,
  op: event.op,
  state: event.state,
  ownerId: event.userId,
};

/** Joins an Appointment to the event row of the calendar it's to be on: at most one is wanted. */
export const wantedEventOf = (appointmentId: typeof schema.appointment.id) =>
  and(eq(event.appointmentId, appointmentId), eq(event.wanted, true));

/** Joins an event row to the person whose calendar it's on. */
export const eventOwnerOf = eq(schema.user.id, event.userId);

/** An Appointment's calendar as `callerId` sees it, from `appointmentCalendarColumns`; `ownerName` comes with a row. */
export function appointmentCalendar(
  row: (Pick<typeof event.$inferSelect, "accountId" | "calendarId" | "op" | "state"> & { ownerId: string }) | null,
  ownerName: string | null,
  callerId: string,
): AppointmentCalendar | null {
  if (row === null) return null;
  const { accountId, calendarId, op, state, ownerId } = row;
  const status = state === "done" ? (op === "upsert" ? "added" : "removed") : state;
  return { accountId, calendarId, status, owner: { name: ownerName!, isCaller: ownerId === callerId } };
}

/**
 * Whether `choice` is a calendar on one of the user's Connected Accounts that `providers` can write to. The calendar
 * itself isn't checked with the provider: one the user doesn't own refuses the write, which shows as failed.
 */
export async function isConnectedCalendar(db: Writer, providers: CalendarProviders, userId: string, choice: CalendarChoice) {
  const [account] = await db
    .select({ providerId: schema.authAccount.providerId, scope: schema.authAccount.scope })
    .from(schema.authAccount)
    .where(and(eq(schema.authAccount.id, choice.accountId), eq(schema.authAccount.userId, userId)));
  return account !== undefined && providers[account.providerId]?.canWrite(account) === true;
}

/** The calendar an Appointment is to be on and whose it is, or undefined when it's on none. */
export async function wantedCalendarOf(db: Writer, appointmentId: string) {
  const [row] = await db
    .select({ userId: event.userId, accountId: event.accountId, calendarId: event.calendarId })
    .from(event)
    .where(and(eq(event.appointmentId, appointmentId), eq(event.wanted, true)));
  return row;
}

/** The idempotency key an Appointment's events are written with: its uuid in hex, which Google's base32hex ids allow. */
const idempotencyKeyOf = (appointmentId: string) => appointmentId.replaceAll("-", "");

/**
 * Records, in `tx` with the change to the Appointment, the calendar writes the change calls for, before any
 * provider is called: each of its events, whoever's calendar it's on, is to be upserted while the Appointment is on
 * its calendar and not cancelled, and deleted otherwise. `calendar` moves it to another of `userId`'s calendars, or
 * with null takes it off; undefined leaves it where it is. A deleted Appointment's events are all deleted.
 */
export async function recordCalendarWrites(
  tx: Writer,
  userId: string,
  appointmentId: string,
  change: { calendar?: CalendarChoice | null; cancelled: boolean; deleted?: boolean },
) {
  const { calendar, cancelled, deleted = false } = change;
  const rows = await tx
    .select({ id: event.id, accountId: event.accountId, calendarId: event.calendarId, wanted: event.wanted, op: event.op, state: event.state })
    .from(event)
    .where(eq(event.appointmentId, appointmentId));
  const onCalendar = (row: { accountId: string; calendarId: string }) =>
    calendar === undefined ? undefined : calendar !== null && row.accountId === calendar.accountId && row.calendarId === calendar.calendarId;

  if (calendar && !rows.some((row) => onCalendar(row))) {
    const [added] = await tx
      .insert(event)
      .values({ userId, appointmentId, ...calendar, idempotencyKey: idempotencyKeyOf(appointmentId), wanted: true, op: "upsert", state: "pending" })
      .returning({ id: event.id });
    rows.push({ id: added!.id, ...calendar, wanted: true, op: "upsert", state: "pending" });
  }
  for (const row of rows) {
    const wanted = onCalendar(row) ?? row.wanted;
    const op = wanted && !cancelled && !deleted ? "upsert" : "delete";
    // Already deleted, and nothing to bring back.
    if (op === "delete" && row.op === "delete" && row.state === "done" && wanted === row.wanted) continue;
    await tx
      .update(event)
      .set({ wanted, op, state: "pending", revision: sql`${event.revision} + 1` })
      .where(eq(event.id, row.id));
  }
}

/** Records a retry of each of an Appointment's writes that hasn't been carried out, whoever's calendar it's on. */
export async function recordCalendarRetry(db: Writer, appointmentId: string) {
  await db
    .update(event)
    .set({ state: "pending", revision: sql`${event.revision} + 1` })
    .where(and(eq(event.appointmentId, appointmentId), ne(event.state, "done")));
}

/**
 * Carries out the recorded writes for an Appointment, `body` saying what its event is to say (null once it's
 * deleted), each through the Connected Account of the person whose calendar it's on, and retries any deletes left
 * over on the calendars of the Household's people from Appointments that aren't the Household's: deleted since, or
 * left behind in a Household the person was in. With a null `appointmentId` it does only those. Each answer is saved
 * unless a later write was recorded meanwhile, which a later run carries out. An event deleted from a calendar the
 * Appointment isn't on any more is done with, and its row goes.
 */
export async function syncCalendarEvents(
  db: Database,
  providers: CalendarProviders,
  householdId: string,
  appointmentId: string | null,
  body: CalendarEventBody | null,
) {
  const rows = await db
    .select({ row: event, providerId: schema.authAccount.providerId })
    .from(event)
    .innerJoin(schema.authAccount, eq(schema.authAccount.id, event.accountId))
    .where(
      and(
        ne(event.state, "done"),
        or(
          appointmentId === null ? undefined : eq(event.appointmentId, appointmentId),
          and(
            eq(event.op, "delete"),
            inArray(event.state, ["pending", "failed", "reconnect"]),
            inArray(
              event.userId,
              db.select({ userId: schema.householdMember.userId }).from(schema.householdMember).where(eq(schema.householdMember.householdId, householdId)),
            ),
            notExists(
              db
                .select({ id: schema.appointment.id })
                .from(schema.appointment)
                .where(and(eq(schema.appointment.id, event.appointmentId), eq(schema.appointment.householdId, householdId))),
            ),
          ),
        ),
      ),
    );

  for (const { row, providerId } of rows) {
    const provider = providers[providerId];
    if (!provider) continue;
    const { userId, accountId, calendarId, idempotencyKey, providerEventId } = row;
    const target = { userId, accountId, calendarId, idempotencyKey, providerEventId };
    const unchanged = and(eq(event.id, row.id), eq(event.revision, row.revision));

    if (row.op === "upsert") {
      if (body === null) continue;
      const result = await provider.upsertEvent(target, body);
      await db
        .update(event)
        .set(result.outcome === "done" ? { state: "done", providerEventId: result.providerEventId } : { state: result.outcome })
        .where(unchanged);
      continue;
    }
    const outcome = await provider.deleteEvent(target);
    // Deleted from a calendar the Appointment isn't on (any more): the row is done with.
    const gone = outcome === "done" && (!row.wanted || row.appointmentId !== appointmentId || body === null);
    if (gone) await db.delete(event).where(unchanged);
    else await db.update(event).set({ state: outcome, ...(outcome === "done" ? { providerEventId: null } : {}) }).where(unchanged);
  }
}
