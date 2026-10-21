import type { Vehicle } from "@adulting/api";
import { centsFromText } from "@adulting/shared";

// Formatting and form parsing for Vehicles, in a plain module so server components can call it too.

const miles = new Intl.NumberFormat("en-US");

/** A mileage for people, e.g. 43760 → "43,760 mi". */
export function formatMileage(mileage: number) {
  return `${miles.format(mileage)} mi`;
}

/** A mileage someone typed ("43,760"), or NaN, which the contract refuses, if it isn't whole miles. */
export function mileageFromText(text: string) {
  const digits = text.trim().replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/** What identifies a Vehicle beyond its name, e.g. "2019 Honda Civic"; empty when none is known. */
export function vehicleDescription(vehicle: Pick<Vehicle, "year" | "make" | "model">) {
  return [vehicle.year, vehicle.make, vehicle.model].filter((part) => part !== null).join(" ");
}

/** A Vehicle form's fields, as the API takes them: blank details are none. */
export function vehicleFields(form: HTMLFormElement) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const year = text("year");
  const purchaseDate = text("purchaseDate");
  const price = text("purchasePrice");
  return {
    name: data.get("name"),
    year: year === "" ? null : Number(year),
    make: text("make"),
    model: text("model"),
    vin: text("vin"),
    licensePlate: text("licensePlate"),
    purchaseDate: purchaseDate === "" ? null : purchaseDate,
    // NaN for an amount that isn't one, which the contract refuses.
    purchasePriceCents: price === "" ? null : (centsFromText(price) ?? Number.NaN),
  };
}
