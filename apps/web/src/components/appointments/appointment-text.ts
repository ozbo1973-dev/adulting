import type { Appointment, MaintenanceItem, Vehicle } from "@adulting/api";
import { appointmentLinkLabel } from "@adulting/shared";

// Formatting and form parsing for Appointments, in a plain module so server components can call it too.

const whenFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * When an Appointment is, on the wall clock it was made in, e.g. "Wed, Oct 28, 2026, 9:30 AM". Its time zone
 * is named when it isn't `userTimeZone`, the user's now.
 */
export function appointmentWhen(appointment: Pick<Appointment, "date" | "time" | "timeZone">, userTimeZone: string | null) {
  // The wall-clock time as if in UTC, formatted in UTC, so no time zone moves it.
  const when = whenFormat.format(new Date(`${appointment.date}T${appointment.time}:00Z`));
  return appointment.timeZone === (userTimeZone ?? "UTC") ? when : `${when} (${appointment.timeZone})`;
}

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

/** An Appointment form's fields, as the API takes them: blank details are none. */
export function appointmentFields(form: HTMLFormElement) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "").trim();
  return {
    title: data.get("title"),
    date: text("date"),
    time: text("time"),
    location: text("location"),
    notes: text("notes"),
    ...linkFromValue(text("for")),
  };
}
