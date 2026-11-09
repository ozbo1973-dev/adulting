import { schema, type Database } from "@adulting/database";
import {
  appointmentEventDescription,
  appointmentEventEnd,
  appointmentIcs,
  appointmentLinkLabel,
  instantIn,
} from "@adulting/shared";
import type { AppointmentCreate, AppointmentFilter, AppointmentUpdate, CalendarChoice } from "@adulting/validation";
import { and, asc, desc, eq, gte, isNull, lt, type SQL } from "drizzle-orm";
import {
  appointmentCalendar,
  appointmentCalendarColumns,
  eventOwnerOf,
  isConnectedCalendar,
  recordCalendarRetry,
  recordCalendarWrites,
  syncCalendarEvents,
  wantedCalendarOf,
  wantedEventOf,
  type AppointmentCalendar,
  type CalendarEventBody,
  type CalendarProviders,
} from "./calendar-sync";
import { effectivePreferences } from "./effective-preferences";
import { isFailure } from "./failure";
import type { Caller } from "./households";
import type { Writer } from "./writer";
import { isId } from "./id-param";
import { scheduleAppointmentReminders } from "./appointment-reminders";

/** A Vehicle or Maintenance Item an Appointment is for, by name. */
type NamedLink = { id: string; name: string };

/**
 * A scheduled time the user has to attend. `date` ("YYYY-MM-DD") and `time` ("HH:MM") are on the wall clock in
 * `timeZone`, the user's when it was added; `startsAt` is the instant they name.
 */
export type Appointment = {
  id: string;
  title: string;
  date: string;
  time: string;
  timeZone: string;
  /** ISO 8601, in UTC. */
  startsAt: string;
  location: string | null;
  notes: string | null;
  cancelled: boolean;
  /** Whether the user has marked it done, having attended it. */
  done: boolean;
  /** When its Reminders are sent, in minutes before it starts, longest first; empty for none. */
  reminderMinutes: number[];
  /** Set whenever `maintenanceItem` is: an Appointment for an item is for its Vehicle too. */
  vehicle: NamedLink | null;
  maintenanceItem: NamedLink | null;
  /** The connected calendar it's added to as an event, how that stands and whose it is; null when it's on none. */
  calendar: AppointmentCalendar | null;
};

/** Why a change to an Appointment didn't happen. Another Household's are "not found", as if they didn't exist. */
export type AppointmentFailure =
  | { error: "not_found" }
  | { error: "link_not_found" }
  | { error: "item_not_on_vehicle" }
  | { error: "calendar_not_found" }
  | { error: "calendar_not_yours" };

const appointmentColumns = {
  id: schema.appointment.id,
  title: schema.appointment.title,
  date: schema.appointment.date,
  time: schema.appointment.time,
  timeZone: schema.appointment.timeZone,
  startsAt: schema.appointment.startsAt,
  location: schema.appointment.location,
  notes: schema.appointment.notes,
  cancelledAt: schema.appointment.cancelledAt,
  doneAt: schema.appointment.doneAt,
  reminderMinutes: schema.appointment.reminderMinutes,
  vehicleId: schema.vehicle.id,
  vehicleName: schema.vehicle.name,
  maintenanceItemId: schema.maintenanceItem.id,
  maintenanceItemName: schema.maintenanceItem.name,
  calendar: appointmentCalendarColumns,
  calendarOwnerName: schema.user.name,
};

/** A time as Postgres gives it ("HH:MM:SS"), to the minute, as Appointments are. */
function toMinute(time: string) {
  return time.slice(0, 5);
}

function ownAppointment(householdId: string, id: string) {
  return and(eq(schema.appointment.id, id), eq(schema.appointment.householdId, householdId));
}

/** The Household's Appointments matching `where`, in `order` (the first `limit` of them, given one), with what each is linked to. */
async function appointmentsWhere(
  db: Database,
  { householdId, userId }: Caller,
  where: SQL | undefined,
  order: SQL[] = [asc(schema.appointment.startsAt), asc(schema.appointment.seq)],
  limit?: number,
): Promise<Appointment[]> {
  const query = db
    .select(appointmentColumns)
    .from(schema.appointment)
    .leftJoin(schema.vehicle, eq(schema.vehicle.id, schema.appointment.vehicleId))
    .leftJoin(schema.maintenanceItem, eq(schema.maintenanceItem.id, schema.appointment.maintenanceItemId))
    .leftJoin(schema.calendarEvent, wantedEventOf(schema.appointment.id))
    .leftJoin(schema.user, eventOwnerOf)
    .where(and(eq(schema.appointment.householdId, householdId), where))
    .orderBy(...order)
    .$dynamic();
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map(({ time, startsAt, cancelledAt, doneAt, vehicleId, vehicleName, maintenanceItemId, maintenanceItemName, calendar, calendarOwnerName, ...row }) => ({
    ...row,
    time: toMinute(time),
    startsAt: startsAt.toISOString(),
    cancelled: cancelledAt !== null,
    done: doneAt !== null,
    vehicle: vehicleId === null || vehicleName === null ? null : { id: vehicleId, name: vehicleName },
    maintenanceItem:
      maintenanceItemId === null || maintenanceItemName === null ? null : { id: maintenanceItemId, name: maintenanceItemName },
    calendar: appointmentCalendar(calendar, calendarOwnerName, userId),
  }));
}

/** The Household's Appointments: upcoming ones (yet to start) soonest first, past ones latest first; all, earliest first. */
export function listAppointments(db: Database, caller: Caller, { when }: AppointmentFilter): Promise<Appointment[]> {
  const now = new Date();
  switch (when) {
    case "upcoming":
      return appointmentsWhere(db, caller, gte(schema.appointment.startsAt, now));
    case "past":
      return appointmentsWhere(db, caller, lt(schema.appointment.startsAt, now), [
        desc(schema.appointment.startsAt),
        desc(schema.appointment.seq),
      ]);
    case undefined:
      return appointmentsWhere(db, caller, undefined);
  }
}

/**
 * The next `limit` of the Household's Appointments still to attend: yet to start, neither cancelled nor done, and not for
 * an archived Vehicle; soonest first.
 */
export function listNextAppointments(db: Database, caller: Caller, limit: number): Promise<Appointment[]> {
  return appointmentsWhere(
    db,
    caller,
    and(
      gte(schema.appointment.startsAt, new Date()),
      isNull(schema.appointment.cancelledAt),
      isNull(schema.appointment.doneAt),
      isNull(schema.vehicle.archivedAt),
    ),
    undefined,
    limit,
  );
}

/** One of the Household's Appointments, or undefined if it has no such Appointment. */
export async function getAppointment(db: Database, caller: Caller, id: string): Promise<Appointment | undefined> {
  if (!isId(id)) return undefined;
  const [appointment] = await appointmentsWhere(db, caller, eq(schema.appointment.id, id));
  return appointment;
}

/** What an Appointment is for, as stored: a Vehicle, an item with its Vehicle, or neither. */
type AppointmentLinks = { vehicleId: string | null; maintenanceItemId: string | null };

/**
 * The links `requested` names, checked to be the Household's own: an item's Vehicle is taken as the Appointment's
 * unless another one is named, which is refused.
 */
async function checkedLinks(
  db: Database,
  householdId: string,
  requested: { vehicleId?: string | null; maintenanceItemId: string | null },
): Promise<AppointmentLinks | AppointmentFailure> {
  const { vehicleId = null, maintenanceItemId } = requested;
  if (maintenanceItemId !== null) {
    const [item] = await db
      .select({ vehicleId: schema.maintenanceItem.vehicleId })
      .from(schema.maintenanceItem)
      .where(and(eq(schema.maintenanceItem.id, maintenanceItemId), eq(schema.maintenanceItem.householdId, householdId)));
    if (!item) return { error: "link_not_found" };
    if (requested.vehicleId !== undefined && vehicleId !== item.vehicleId) return { error: "item_not_on_vehicle" };
    return { vehicleId: item.vehicleId, maintenanceItemId };
  }
  if (vehicleId !== null) {
    const [vehicle] = await db
      .select({ id: schema.vehicle.id })
      .from(schema.vehicle)
      .where(and(eq(schema.vehicle.id, vehicleId), eq(schema.vehicle.householdId, householdId)));
    if (!vehicle) return { error: "link_not_found" };
  }
  return { vehicleId, maintenanceItemId: null };
}

/**
 * Checks a calendar an Appointment is to be added to is on one of the user's Connected Accounts that `providers`
 * can write to; none can be chosen without providers, i.e. while connected calendars are switched off.
 */
async function checkedCalendar(
  db: Writer,
  providers: CalendarProviders | undefined,
  userId: string,
  calendar: CalendarChoice | null | undefined,
): Promise<AppointmentFailure | undefined> {
  if (!calendar) return undefined;
  if (!providers || !(await isConnectedCalendar(db, providers, userId, calendar))) return { error: "calendar_not_found" };
  return undefined;
}

/**
 * The change to make to an Appointment's calendar, of `calendar` as asked for by `userId`. A Calendar Event on someone
 * else's calendar stays there: only they can move it or take it off, and saving it where it is changes nothing.
 */
async function checkedCalendarChange(
  tx: Writer,
  providers: CalendarProviders | undefined,
  userId: string,
  id: string,
  calendar: CalendarChoice | null | undefined,
): Promise<{ calendar: CalendarChoice | null | undefined } | AppointmentFailure> {
  if (calendar === undefined) return { calendar };
  const current = await wantedCalendarOf(tx, id);
  if (current && current.userId !== userId) {
    const sameCalendar = calendar?.accountId === current.accountId && calendar.calendarId === current.calendarId;
    return sameCalendar ? { calendar: undefined } : { error: "calendar_not_yours" };
  }
  return (await checkedCalendar(tx, providers, userId, calendar)) ?? { calendar };
}

/** What an Appointment's calendar event says: the same as its `.ics` file. */
function eventBodyOf(appointment: Appointment): CalendarEventBody {
  const start = new Date(appointment.startsAt);
  return {
    summary: appointment.title,
    description: appointmentEventDescription({ linkedTo: appointmentLinkLabel(appointment), notes: appointment.notes }) || null,
    location: appointment.location,
    start,
    end: appointmentEventEnd(start),
    timeZone: appointment.timeZone,
  };
}

/** Carries out the calendar writes recorded for one of the Household's Appointments, then reads it with how they went. */
async function syncAndGet(db: Database, providers: CalendarProviders | undefined, caller: Caller, id: string) {
  const appointment = await getAppointment(db, caller, id);
  if (!providers || !appointment) return appointment;
  await syncCalendarEvents(db, providers, caller.householdId, id, eventBodyOf(appointment));
  return getAppointment(db, caller, id);
}

/**
 * Adds an Appointment at a time in the user's time zone (UTC until they save one), linked as `input` says, and
 * schedules its Reminders: the user's default ones unless `input` names others. Given a calendar, it's added to it
 * as an event through `providers`.
 */
export async function createAppointment(
  db: Database,
  caller: Caller,
  { vehicleId, maintenanceItemId = null, reminderMinutes, calendar, ...input }: AppointmentCreate,
  providers?: CalendarProviders,
): Promise<Appointment | AppointmentFailure> {
  const { householdId, userId } = caller;
  const links = await checkedLinks(db, householdId, { vehicleId, maintenanceItemId });
  if (isFailure(links)) return links;
  const calendarFailure = await checkedCalendar(db, providers, userId, calendar);
  if (calendarFailure) return calendarFailure;
  const { timeZone, appointmentReminderMinutes } = await effectivePreferences(db, userId);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.appointment)
      .values({
        householdId,
        ...input,
        ...links,
        timeZone,
        startsAt: instantIn(timeZone, input.date, input.time),
        reminderMinutes: reminderMinutes ?? [...appointmentReminderMinutes],
        remindersSetBy: userId,
      })
      .returning({ id: schema.appointment.id });
    await scheduleAppointmentReminders(tx, householdId, row!.id);
    if (calendar) await recordCalendarWrites(tx, userId, row!.id, { calendar, cancelled: false });
    return row!.id;
  });
  return (await syncAndGet(db, providers, caller, id))!;
}

/**
 * Saves the changes in `update` to one of the Household's Appointments; it keeps its time zone. `cancelled` cancels
 * or restores it, and `done` marks it done or not. Linking an item links its Vehicle too, and an item can't stay
 * linked to another Vehicle. Its Reminders are scheduled again for what it is now, and its calendar event is
 * updated, or deleted while it's cancelled; `calendar` moves it to another calendar, or with null takes it off.
 */
export async function updateAppointment(
  db: Database,
  caller: Caller,
  id: string,
  { cancelled, done, vehicleId, maintenanceItemId, calendar, ...changes }: AppointmentUpdate,
  providers?: CalendarProviders,
): Promise<Appointment | AppointmentFailure> {
  const { householdId, userId } = caller;
  const [current] = await db
    .select({
      date: schema.appointment.date,
      time: schema.appointment.time,
      timeZone: schema.appointment.timeZone,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
      vehicleId: schema.appointment.vehicleId,
      maintenanceItemId: schema.appointment.maintenanceItemId,
      reminderMinutes: schema.appointment.reminderMinutes,
    })
    .from(schema.appointment)
    .where(ownAppointment(householdId, id));
  if (!current) return { error: "not_found" };

  let links: AppointmentLinks | undefined;
  if (vehicleId !== undefined || maintenanceItemId !== undefined) {
    const checked = await checkedLinks(db, householdId, {
      // A new item alone brings its own Vehicle; a new Vehicle alone must suit the item kept.
      vehicleId: maintenanceItemId === undefined ? (vehicleId ?? null) : vehicleId,
      maintenanceItemId: maintenanceItemId === undefined ? current.maintenanceItemId : maintenanceItemId,
    });
    if (isFailure(checked)) return checked;
    links = checked;
  }
  const date = changes.date ?? current.date;
  const time = changes.time ?? toMinute(current.time);
  const startsAt =
    changes.date === undefined && changes.time === undefined ? undefined : instantIn(current.timeZone, date, time);
  const set = {
    ...changes,
    ...links,
    ...(startsAt === undefined ? {} : { startsAt }),
    // Saving the form leaves them as they were, without taking them over from whoever chose them.
    ...(changes.reminderMinutes === undefined || sameMinutes(changes.reminderMinutes, current.reminderMinutes)
      ? {}
      : { remindersSetBy: userId }),
    ...(cancelled === undefined ? {} : { cancelledAt: stampedAt(cancelled, current.cancelledAt) }),
    ...(done === undefined ? {} : { doneAt: stampedAt(done, current.doneAt) }),
  };
  if (Object.keys(set).length > 0 || calendar !== undefined) {
    const refused = await db.transaction(async (tx) => {
      // One change at a time, so that two people can't each add it to a calendar of their own.
      await tx.select({ id: schema.appointment.id }).from(schema.appointment).where(ownAppointment(householdId, id)).for("update");
      const change = await checkedCalendarChange(tx, providers, userId, id, calendar);
      if (isFailure(change)) return change;
      if (Object.keys(set).length > 0) await tx.update(schema.appointment).set(set).where(ownAppointment(householdId, id));
      await scheduleAppointmentReminders(tx, householdId, id);
      // Marking it done leaves its event as it is.
      if (change.calendar !== undefined || Object.keys(set).some((key) => key !== "doneAt")) {
        const isCancelled = cancelled ?? current.cancelledAt !== null;
        await recordCalendarWrites(tx, userId, id, { calendar: change.calendar, cancelled: isCancelled });
      }
      return undefined;
    });
    if (refused) return refused;
  }
  return (await syncAndGet(db, providers, caller, id)) ?? { error: "not_found" };
}

function sameMinutes(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

/** When a state such as cancelled or done is set `on`: kept from `since` if it already was, so it's when it was first set. */
function stampedAt(on: boolean, since: Date | null) {
  return on ? (since ?? new Date()) : null;
}

/** Deletes one of the Household's Appointments, and with it the Reminders it has yet to send and its calendar event. */
export async function deleteAppointment(
  db: Database,
  { householdId, userId }: Caller,
  id: string,
  providers?: CalendarProviders,
): Promise<{ deleted: true } | AppointmentFailure> {
  const deleted = await db.transaction(async (tx) => {
    const rows = await tx.delete(schema.appointment).where(ownAppointment(householdId, id)).returning({ id: schema.appointment.id });
    if (rows.length > 0) await recordCalendarWrites(tx, userId, id, { cancelled: true, deleted: true });
    return rows.length > 0;
  });
  if (!deleted) return { error: "not_found" };
  if (providers) await syncCalendarEvents(db, providers, householdId, id, null);
  return { deleted: true };
}

/** Tries again each of an Appointment's calendar writes that failed, or waited on a reconnect. */
export async function retryAppointmentCalendar(
  db: Database,
  providers: CalendarProviders,
  caller: Caller,
  id: string,
): Promise<Appointment | AppointmentFailure> {
  if (!(await getAppointment(db, caller, id))) return { error: "not_found" };
  await recordCalendarRetry(db, id);
  return (await syncAndGet(db, providers, caller, id)) ?? { error: "not_found" };
}

/** One of the Household's Appointments as an `.ics` file made now, or undefined if it has no such Appointment. */
export async function appointmentCalendarFile(
  db: Database,
  caller: Caller,
  id: string,
): Promise<{ filename: string; ics: string } | undefined> {
  const appointment = await getAppointment(db, caller, id);
  if (!appointment) return undefined;
  return {
    filename: `${fileNameOf(appointment.title)}.ics`,
    ics: appointmentIcs({ ...appointment, linkedTo: appointmentLinkLabel(appointment) }, new Date()),
  };
}

/** A title as a plain file name, e.g. "Oil change @ Main St!" → "oil-change-main-st"; "appointment" if nothing's left. */
function fileNameOf(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? "appointment" : slug;
}
