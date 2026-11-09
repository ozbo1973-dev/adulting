import type { AppointmentCalendar, CalendarConnections, MaintenanceItem, Vehicle } from "@adulting/api";
import type { CalendarChoice, CalendarProviderId } from "@adulting/validation";
import { appointmentLinkLabel } from "@adulting/shared";
// Relative, not "@/lib/form-fields": Vitest doesn't resolve the "@/" alias, and this module's tests import it.
import { formFields } from "../../lib/form-fields";
import { reminderMinutesFrom } from "../reminders/reminder-text";

// Formatting and form parsing for Appointments, in a plain module so server components can call it too.

/** A Vehicle an Appointment can be for, with the Maintenance Items it can be for. */
export type LinkGroup = { vehicle: { id: string; name: string }; items: { id: string; name: string }[] };

/** What Appointments can be for: each of `vehicles`, in order, with its items among `items`. */
export function linkGroups(
  vehicles: Pick<Vehicle, "id" | "name">[],
  items: Pick<MaintenanceItem, "id" | "name" | "vehicleId">[],
): LinkGroup[] {
  return vehicles.map(({ id, name }) => ({
    vehicle: { id, name },
    items: items.filter((item) => item.vehicleId === id).map((item) => ({ id: item.id, name: item.name })),
  }));
}

/** What an Appointment is for, as the API takes it. */
type AppointmentLinks = { vehicleId: string | null; maintenanceItemId: string | null };

/** The "For" choice naming an Appointment's link: "" for nothing, "vehicle:<id>" or "item:<vehicleId>:<itemId>". */
export function linkValue(link: AppointmentLinks) {
  if (link.vehicleId === null) return "";
  return link.maintenanceItemId === null ? `vehicle:${link.vehicleId}` : `item:${link.vehicleId}:${link.maintenanceItemId}`;
}

/** The link a "For" choice names; see linkValue. */
export function linkFromValue(value: string): AppointmentLinks {
  const [kind, vehicleId = null, maintenanceItemId = null] = value.split(":");
  switch (kind) {
    case "vehicle":
      return { vehicleId, maintenanceItemId: null };
    case "item":
      return { vehicleId, maintenanceItemId };
    default:
      return { vehicleId: null, maintenanceItemId: null };
  }
}

/** Each "For" choice `groups` offer, by Vehicle: the Vehicle itself, then each of its items. */
export function linkOptions(groups: LinkGroup[]) {
  return groups.map(({ vehicle, items }) => ({
    vehicle,
    options: [
      { value: linkValue({ vehicleId: vehicle.id, maintenanceItemId: null }), label: vehicle.name },
      ...items.map((item) => ({
        value: linkValue({ vehicleId: vehicle.id, maintenanceItemId: item.id }),
        label: appointmentLinkLabel({ vehicle, maintenanceItem: item }),
      })),
    ],
  }));
}

/** What a new Appointment form starts with: its title, date and "For" choice. */
export type AppointmentDraft = { title: string; date: string; link: string };

/**
 * The Appointment that "Schedule" on a Maintenance Item starts: for the item and its Vehicle, titled for it, on
 * the day it's next due, or `today` when that's passed or it has no due date.
 */
export function scheduledAppointment(
  item: Pick<MaintenanceItem, "id" | "vehicleId" | "name" | "nextDue">,
  today: string,
): AppointmentDraft {
  const due = item.nextDue?.date;
  return {
    title: item.name,
    date: due != null && due > today ? due : today,
    link: linkValue({ vehicleId: item.vehicleId, maintenanceItemId: item.id }),
  };
}

/** The calendar choice naming a calendar on a Connected Account; its ids can hold any character. */
export function calendarValue(choice: CalendarChoice) {
  return JSON.stringify([choice.accountId, choice.calendarId]);
}

/** The calendar a calendar choice names; see calendarValue. */
export function calendarFromValue(value: string): CalendarChoice {
  const [accountId, calendarId] = JSON.parse(value) as [string, string];
  return { accountId, calendarId };
}

/** The calendar an event is on, for its text: the viewer's own by name (see `calendarName`), or whose it is. */
export function calendarLabel(calendars: CalendarOptions | undefined, calendar: AppointmentCalendar) {
  return calendar.owner.isCaller ? calendarName(calendars, calendar) : `${calendar.owner.name}'s calendar`;
}

/** The name a calendar is offered by, or its id when it isn't offered (its account can't list it now). */
export function calendarName(calendars: CalendarOptions | undefined, calendar: CalendarChoice) {
  const value = calendarValue(calendar);
  return calendars?.options.find((option) => option.value === value)?.label ?? calendar.calendarId;
}

/** Who has to reconnect a calendar's account, and so what its event's status says when its tokens are refused. */
export function reconnectMessage(calendar: AppointmentCalendar, label: string) {
  return calendar.owner.isCaller
    ? `Reconnect this calendar's account to update ${label}.`
    : `${calendar.owner.name} needs to reconnect their calendar's account to update it.`;
}

/** What an account is called when its provider gave no email. */
const providerAccount: Record<CalendarProviderId, string> = { google: "Google account", microsoft: "Microsoft account" };

/** The calendars an Appointment can be added to, and the one a new Appointment starts on. */
export type CalendarOptions = { options: { value: string; label: string }[]; defaultValue: string };

/**
 * Each calendar the user's connected accounts own, as listed (an account its provider won't answer for offers none),
 * named with its account's email when there are several. A new Appointment starts on the default calendar, or the
 * first offered without one; "" when none is.
 */
export function calendarOptions({ accounts, defaultCalendar }: CalendarConnections): CalendarOptions {
  const listed = accounts.filter((account) => account.calendars !== null);
  const options = listed.flatMap((account) =>
    (account.calendars ?? []).map((calendar) => ({
      value: calendarValue({ accountId: account.accountId, calendarId: calendar.id }),
      label: listed.length > 1 ? `${calendar.name} (${account.email ?? providerAccount[account.provider]})` : calendar.name,
    })),
  );
  const preferred = defaultCalendar && calendarValue(defaultCalendar);
  const defaultValue = options.find((option) => option.value === preferred)?.value ?? options[0]?.value ?? "";
  return { options, defaultValue };
}

/**
 * An Appointment form's calendar, as the API takes it: the chosen one while "Add to calendar" is ticked, else null.
 * Nothing when the form offers no calendars, so an Appointment stays where it is.
 */
function calendarField(form: HTMLFormElement): { calendar?: CalendarChoice | null } {
  const { text } = formFields(form);
  const value = text("calendar");
  if (value === "") return {};
  return { calendar: text("addToCalendar") === "on" ? calendarFromValue(value) : null };
}

/**
 * An Appointment form's fields, as the API takes them: blank details are none, unticked Reminders aren't sent, and
 * an unticked "Add to calendar" takes it off its calendar.
 */
export function appointmentFields(form: HTMLFormElement) {
  const { text } = formFields(form);
  return {
    title: text("title"),
    date: text("date"),
    time: text("time"),
    location: text("location"),
    notes: text("notes"),
    ...linkFromValue(text("for")),
    reminderMinutes: reminderMinutesFrom(form),
    ...calendarField(form),
  };
}
