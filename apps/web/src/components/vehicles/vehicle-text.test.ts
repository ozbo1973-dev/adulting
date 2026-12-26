import type { MaintenanceSuggestion } from "@adulting/shared";
import { describe, expect, it } from "vitest";
import {
  scheduleDescription,
  serviceRecordFromAppointment,
  startingItems,
  suggestionField,
  vehicleCreateNamingItems,
} from "./vehicle-text";

const suggestions: MaintenanceSuggestion[] = [
  { name: "Oil change", repeat: "from_completion", intervalMonths: 6, intervalMiles: 5_000, tickedByDefault: false },
  { name: "Tire rotation", repeat: "from_completion", intervalMonths: 6, intervalMiles: 7_500, tickedByDefault: false },
  {
    name: "Registration renewal",
    repeat: "fixed_date",
    intervalMonths: 12,
    dueDateLabel: "Expires",
    tickedByDefault: true,
  },
];

/** The add-Vehicle form's suggested list as submitted: `fields` maps each suggestion's index to what it holds. */
function formData(fields: Record<number, Record<string, string>>) {
  const data = new FormData();
  for (const [index, values] of Object.entries(fields)) {
    for (const [field, value] of Object.entries(values)) data.set(suggestionField(Number(index), field), value);
  }
  return data;
}

describe("startingItems", () => {
  it("is exactly the ticked suggestions, at the intervals and expiry date entered", () => {
    const data = formData({
      0: { ticked: "on", intervalMonths: "4", intervalMiles: "3,000" },
      1: { intervalMonths: "6", intervalMiles: "7,500" },
      2: { ticked: "on", intervalMonths: "24", dueDate: "2027-03-31" },
    });

    expect(startingItems(data, suggestions)).toEqual([
      { name: "Oil change", repeat: "from_completion", intervalMonths: 4, intervalMiles: 3_000 },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 24, dueDate: "2027-03-31" },
    ]);
  });

  it("takes a blank interval as none, and a blank expiry date as none for the contract to ask for", () => {
    const data = formData({
      0: { ticked: "on", intervalMonths: "", intervalMiles: "5000" },
      2: { ticked: "on", intervalMonths: "12", dueDate: "" },
    });

    expect(startingItems(data, suggestions)).toEqual([
      { name: "Oil change", repeat: "from_completion", intervalMonths: null, intervalMiles: 5_000 },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDate: null },
    ]);
  });

  it("is empty when nothing is ticked", () => {
    expect(startingItems(formData({ 2: { intervalMonths: "12", dueDate: "2027-03-31" } }), suggestions)).toEqual([]);
  });
});

describe("vehicleCreateNamingItems", () => {
  const vehicle = {
    name: "Blue Civic",
    year: null,
    make: "",
    model: "",
    vin: "",
    licensePlate: "",
    purchaseDate: null,
    purchasePriceCents: null,
  };

  it("names the starting item a problem is with", () => {
    const parsed = vehicleCreateNamingItems.safeParse({
      ...vehicle,
      maintenanceItems: [{ name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDate: null }],
    });

    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues[0]?.message).toBe(
      "Registration renewal: Enter the date it next falls due",
    );
  });

  it("leaves a problem with the Vehicle itself as it is", () => {
    const parsed = vehicleCreateNamingItems.safeParse({ ...vehicle, name: "", maintenanceItems: [] });

    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues[0]?.message).not.toContain(":");
  });

  it("passes a valid Vehicle through as the contract makes it", () => {
    const parsed = vehicleCreateNamingItems.safeParse({ ...vehicle, maintenanceItems: [] });

    expect(parsed.success && parsed.data.name).toBe("Blue Civic");
  });
});

describe("serviceRecordFromAppointment", () => {
  const today = "2026-10-20";
  const appointment = {
    title: "Oil change",
    date: "2026-10-14",
    location: "Main St Auto",
    maintenanceItem: { id: "item-1", name: "Oil change" },
  };

  it("is on the Appointment's day, at its location, completing its Maintenance Item", () => {
    expect(serviceRecordFromAppointment(appointment, today)).toEqual({
      from: "Oil change",
      date: "2026-10-14",
      shop: "Main St Auto",
      maintenanceItemIds: ["item-1"],
    });
  });

  it("is today for an Appointment marked done ahead of its day, as a service can't be in the future", () => {
    expect(serviceRecordFromAppointment({ ...appointment, date: "2026-10-28" }, today)).toMatchObject({ date: today });
  });

  it("completes nothing for an Appointment for the Vehicle alone", () => {
    expect(serviceRecordFromAppointment({ ...appointment, location: null, maintenanceItem: null }, today)).toEqual({
      from: "Oil change",
      date: "2026-10-14",
      shop: null,
      maintenanceItemIds: [],
    });
  });
});

describe("scheduleDescription", () => {
  it("words the interval months, singular for one, with the miles", () => {
    expect(scheduleDescription({ repeat: "from_completion", intervalMonths: 1, intervalMiles: null })).toBe(
      "Every 1 month, from when last done",
    );
    expect(scheduleDescription({ repeat: "fixed_date", intervalMonths: 12, intervalMiles: null })).toBe(
      "Every 12 months, on a fixed date",
    );
    expect(scheduleDescription({ repeat: "from_completion", intervalMonths: 6, intervalMiles: 5_000 })).toBe(
      "Every 6 months or 5,000 mi, from when last done",
    );
  });
});
