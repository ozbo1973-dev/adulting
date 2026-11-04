import type { Appointment, MaintenanceItem, Vehicle } from "@adulting/api";
import { formatCalendarDate, type DueStatus, type MaintenanceRepeat, type MaintenanceSuggestion } from "@adulting/shared";
import type { StartingItem } from "@adulting/validation";
import type { VariantProps } from "class-variance-authority";
import type { badgeVariants } from "@/components/ui/badge";
// Relative, not "@/lib/form-fields": Vitest doesn't resolve the "@/" alias, and this module's tests import it.
import { formFields } from "../../lib/form-fields";

// Formatting and form parsing for Vehicles, in a plain module so server components can call it too.

const miles = new Intl.NumberFormat("en-US");

/** A mileage for people, e.g. 43760 → "43,760 mi". */
export function formatMileage(mileage: number) {
  return `${miles.format(mileage)} mi`;
}

/** What identifies a Vehicle beyond its name, e.g. "2019 Honda Civic"; empty when none is known. */
export function vehicleDescription(vehicle: Pick<Vehicle, "year" | "make" | "model">) {
  return [vehicle.year, vehicle.make, vehicle.model].filter((part) => part !== null).join(" ");
}

/** A Vehicle form's fields, as the API takes them: blank details are none. */
export function vehicleFields(form: HTMLFormElement) {
  const { text, optionalText, cents } = formFields(form);
  const year = optionalText("year");
  return {
    name: text("name"),
    year: year === null ? null : Number(year),
    make: text("make"),
    model: text("model"),
    vin: text("vin"),
    licensePlate: text("licensePlate"),
    purchaseDate: optionalText("purchaseDate"),
    purchasePriceCents: cents("purchasePrice"),
  };
}

/** The name of a field of the suggested starting list's `index`th row, e.g. "suggestion-0-intervalMonths". */
export function suggestionField(index: number, field: string) {
  return `suggestion-${index}-${field}`;
}

/**
 * The Maintenance Items to add with a new Vehicle, as the API takes them: each of `suggestions` ticked in the
 * add-Vehicle form, at the intervals (and, on a fixed date, the date it next falls due) entered for it.
 */
export function startingItems(data: FormData, suggestions: readonly MaintenanceSuggestion[]): StartingItem[] {
  const fields = formFields(data);
  return suggestions.flatMap((suggestion, index): StartingItem[] => {
    const field = (name: string) => suggestionField(index, name);
    if (fields.text(field("ticked")) === "") return [];
    const { name, repeat } = suggestion;
    const intervalMonths = fields.optionalWhole(field("intervalMonths"));
    switch (repeat) {
      case "from_completion":
        return [{ name, repeat, intervalMonths, intervalMiles: fields.optionalWhole(field("intervalMiles")) }];
      case "fixed_date":
        return [{ name, repeat, intervalMonths, dueDate: fields.optionalText(field("dueDate")) }];
    }
  });
}

/** How each repeat mode reads in a Maintenance Item form. */
export const repeatLabels: Record<MaintenanceRepeat, string> = {
  from_completion: "From when last done",
  fixed_date: "On a fixed date",
  one_time: "One-time",
};

/** How each status reads; a status is null on an archived Vehicle, which has nothing due. */
export const dueStatusLabels: Record<DueStatus, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  not_due: "Not due yet",
  unscheduled: "No due point yet",
  done: "Done",
};

/**
 * The Badge variant each status shows as, on a Vehicle's page and on Reminders alike: Due Soon is always a warning
 * and Overdue always destructive.
 */
export function dueStatusBadgeVariant(status: DueStatus): VariantProps<typeof badgeVariants>["variant"] {
  switch (status) {
    case "due_soon":
      return "warning";
    case "overdue":
      return "destructive";
    case "not_due":
      return "secondary";
    case "unscheduled":
    case "done":
      return "outline";
  }
}

/** How often an item comes round, e.g. "Every 6 months or 5,000 mi, from when last done". */
export function scheduleDescription(item: Pick<MaintenanceItem, "repeat" | "intervalMonths" | "intervalMiles">) {
  const every = [
    item.intervalMonths === null ? null : item.intervalMonths === 1 ? "1 month" : `${item.intervalMonths} months`,
    item.intervalMiles === null ? null : formatMileage(item.intervalMiles),
  ].filter((part) => part !== null);
  switch (item.repeat) {
    case "from_completion":
      return `Every ${every.join(" or ")}, from when last done`;
    case "fixed_date":
      return `Every ${every.join(" or ")}, on a fixed date`;
    case "one_time":
      return "One-time";
  }
}

/** When an item is next due, e.g. "Nov 1, 2026 or 44,000 mi, whichever comes first"; undefined with no due point. */
export function nextDueDescription(item: Pick<MaintenanceItem, "nextDue">) {
  const { nextDue } = item;
  if (nextDue === null) return undefined;
  const points = [
    nextDue.date === null ? null : formatCalendarDate(nextDue.date),
    nextDue.mileage === null ? null : formatMileage(nextDue.mileage),
  ].filter((point) => point !== null);
  if (points.length === 0) return undefined;
  return points.length === 2 ? `${points.join(" or ")}, whichever comes first` : points[0];
}

/** A Maintenance Item form's fields, as the API takes them; fields its repeat mode doesn't use are cleared. */
export function maintenanceItemFields(form: HTMLFormElement) {
  const { text, optionalText, optionalWhole } = formFields(form);
  const repeat = text("repeat") as MaintenanceRepeat;
  const common = { name: text("name"), repeat };
  switch (repeat) {
    case "fixed_date":
      return {
        ...common,
        intervalMonths: optionalWhole("intervalMonths"),
        intervalMiles: null,
        dueDate: optionalText("dueDate"),
        dueMileage: null,
      };
    case "one_time":
      return {
        ...common,
        intervalMonths: null,
        intervalMiles: null,
        dueDate: optionalText("dueDate"),
        dueMileage: optionalWhole("dueMileage"),
      };
    default:
      return {
        ...common,
        intervalMonths: optionalWhole("intervalMonths"),
        intervalMiles: optionalWhole("intervalMiles"),
        lastDoneDate: optionalText("lastDoneDate"),
        lastDoneMileage: optionalWhole("lastDoneMileage"),
        dueDate: optionalText("dueDate"),
        dueMileage: optionalWhole("dueMileage"),
      };
  }
}

/** A Service Record form's fields, as the API takes them: blank details are none, and each ticked item is completed. */
export function serviceRecordFields(form: HTMLFormElement) {
  const { text, cents, whole, list } = formFields(form);
  return {
    date: text("date"),
    mileage: whole("mileage"),
    costCents: cents("cost"),
    shop: text("shop"),
    notes: text("notes"),
    maintenanceItemIds: list("maintenanceItemIds"),
  };
}

/** What a new Service Record form starts with, for the Appointment titled `from`. */
export type ServiceRecordDraft = { from: string; date: string; shop: string | null; maintenanceItemIds: string[] };

/**
 * The Service Record logged for an Appointment marked done: on its day, at its location, completing its
 * Maintenance Item if it's for one. Marked done ahead of its day, it's `today`, as a service can't be in the future.
 */
export function serviceRecordFromAppointment(
  appointment: Pick<Appointment, "title" | "date" | "location" | "maintenanceItem">,
  today: string,
): ServiceRecordDraft {
  return {
    from: appointment.title,
    date: appointment.date < today ? appointment.date : today,
    shop: appointment.location,
    maintenanceItemIds: appointment.maintenanceItem === null ? [] : [appointment.maintenanceItem.id],
  };
}
