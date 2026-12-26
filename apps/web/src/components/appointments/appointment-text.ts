import type { AppointmentCalendar, CalendarConnections, MaintenanceItem, Vehicle } from "@adulting/api";
import type { CalendarChoice, CalendarProviderId } from "@adulting/validation";
import { appointmentLinkLabel } from "@adulting/shared";
import { formFields } from "@/lib/form-fields";
import { reminderMinutesFrom } from "../reminders/reminder-text";

// Formatting and form parsing for Appointments, in a plain module so server components can call it too.

export type LinkGroup = { vehicle: { id: string; name: string }; items: { id: string; name: string }[] };

export function linkGroups(
  vehicles: Pick<Vehicle, "id" | "name">[],
  items: Pick<MaintenanceItem, "id" | "name" | "vehicleId">[],
): LinkGroup[] {
  return vehicles.map(({ id, name }) => ({
    vehicle: { id, name },
    items: items.filter((item) => item.vehicleId === id).map((item) => ({ id: item.id, name: item.name })),
  }));
}

type AppointmentLinks = { vehicleId: string | null; maintenanceItemId: string | null };

/** The "For" choice naming an Appointment's link: "" for nothing, "vehicle:<id>" or "item:<vehicleId>:<itemId>". */
export function linkValue(link: AppointmentLinks) {
  if (link.vehicleId === null) return "";
  return link.maintenanceItemId === null
    ? `vehicle:${link.vehicleId}`
    : `item:${link.vehicleId}:${link.maintenanceItemId}`;
}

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

export type AppointmentDraft = { title: string; date: string; link: string };

/** What "Schedule" on a Maintenance Item fills the new Appointment form with. */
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

/** JSON, as either id can hold any character. */
export function calendarValue(choice: CalendarChoice) {
  return JSON.stringify([choice.accountId, choice.calendarId]);
}

export function calendarFromValue(value: string): CalendarChoice {
  const [accountId, calendarId] = JSON.parse(value) as [string, string];
  return { accountId, calendarId };
}

export function calendarLabel(calendars: CalendarOptions | undefined, calendar: AppointmentCalendar) {
  return calendar.owner.isCaller ? calendarName(calendars, calendar) : `${calendar.owner.name}'s calendar`;
}

/** The id stands in when the calendar isn't offered, as its Connected Account can't list it now. */
export function calendarName(calendars: CalendarOptions | undefined, calendar: CalendarChoice) {
  const value = calendarValue(calendar);
  return calendars?.options.find((option) => option.value === value)?.label ?? calendar.calendarId;
}

/** What a Calendar Event's status says when its Connected Account's tokens are refused. */
export function reconnectMessage(calendar: AppointmentCalendar, label: string) {
  return calendar.owner.isCaller
    ? `Reconnect this calendar's account to update ${label}.`
    : `${calendar.owner.name} needs to reconnect their calendar's account to update it.`;
}

/** What an account is called when its provider gave no email. */
const providerAccount: Record<CalendarProviderId, string> = {
  google: "Google account",
  microsoft: "Microsoft account",
};

/** `defaultValue` is the calendar a new Appointment starts on. */
export type CalendarOptions = { options: { value: string; label: string }[]; defaultValue: string };

/** An account its provider won't answer for offers no calendars. */
export function calendarOptions({ accounts, defaultCalendar }: CalendarConnections): CalendarOptions {
  const listed = accounts.filter((account) => account.calendars !== null);
  const options = listed.flatMap((account) =>
    (account.calendars ?? []).map((calendar) => ({
      value: calendarValue({ accountId: account.accountId, calendarId: calendar.id }),
      label:
        listed.length > 1 ? `${calendar.name} (${account.email ?? providerAccount[account.provider]})` : calendar.name,
    })),
  );
  const preferred = defaultCalendar && calendarValue(defaultCalendar);
  const defaultValue = options.find((option) => option.value === preferred)?.value ?? options[0]?.value ?? "";
  return { options, defaultValue };
}

/** Nothing when the form offers no calendars, so an Appointment stays where it is. */
function calendarField(form: HTMLFormElement): { calendar?: CalendarChoice | null } {
  const { text } = formFields(form);
  const value = text("calendar");
  if (value === "") return {};
  return { calendar: text("addToCalendar") === "on" ? calendarFromValue(value) : null };
}

/** Blank details are none, and an unticked "Add to calendar" takes the Appointment off its calendar. */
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
