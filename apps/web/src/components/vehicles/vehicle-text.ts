import type { Appointment, MaintenanceItem, Vehicle } from "@adulting/api";
import {
  counted,
  formatCalendarDate,
  formatMileage,
  type MaintenanceRepeat,
  type MaintenanceSuggestion,
} from "@adulting/shared";
import { vehicleCreateSchema, type StartingItem } from "@adulting/validation";
import { formFields } from "@/lib/form-fields";

// A plain module, so server components can call it too.

/** e.g. "2019 Honda Civic". */
export function vehicleDescription(vehicle: Pick<Vehicle, "year" | "make" | "model">) {
  return [vehicle.year, vehicle.make, vehicle.model].filter((part) => part !== null).join(" ");
}

/** Blank details are none. */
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

export function suggestionField(index: number, field: string) {
  return `suggestion-${index}-${field}`;
}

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

/** A starting item's problem is named after the item, e.g. "Registration renewal: Enter the date it next falls due". */
export const vehicleCreateNamingItems = {
  safeParse(input: { maintenanceItems: readonly StartingItem[]; [field: string]: unknown }) {
    const parsed = vehicleCreateSchema.safeParse(input);
    if (parsed.success) return parsed;
    const [issue] = parsed.error.issues;
    const [field, index] = issue?.path ?? [];
    const item = field === "maintenanceItems" && typeof index === "number" ? input.maintenanceItems[index] : undefined;
    const message = item ? `${item.name}: ${issue?.message}` : (issue?.message ?? "");
    return { success: false as const, error: { issues: [{ message }] } };
  },
};

export const repeatLabels: Record<MaintenanceRepeat, string> = {
  from_completion: "From when last done",
  fixed_date: "On a fixed date",
  one_time: "One-time",
};

/** e.g. "Every 6 months or 5,000 mi, from when last done". */
export function scheduleDescription(item: Pick<MaintenanceItem, "repeat" | "intervalMonths" | "intervalMiles">) {
  const every = [
    item.intervalMonths === null ? null : counted(item.intervalMonths, "month"),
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

/** e.g. "Nov 1, 2026 or 44,000 mi, whichever comes first". */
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

/** Blank details are none. */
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

/** `from` is the title of the Appointment it starts from. */
export type ServiceRecordDraft = { from: string; date: string; shop: string | null; maintenanceItemIds: string[] };

/** An Appointment marked done ahead of its day gives `today`, as a service can't be in the future. */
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
