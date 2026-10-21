import type { MaintenanceItemCreate, ServiceRecordCreate, VehicleCreate } from "@adulting/validation";
import { isFailure } from "../failure";
import { createMaintenanceItem } from "../maintenance-items";
import { createServiceRecord } from "../service-records";
import { createMileageReading, createVehicle, updateVehicle } from "../vehicles";
import type { SeedPart } from ".";

type SeededVehicle = {
  details: VehicleCreate;
  archived: boolean;
  /** Each reading as how many days before the seed runs, and the odometer then. */
  readings: [daysAgo: number, mileage: number][];
  /** Its Maintenance Items, with each date as how many days before the seed runs (negative for after). */
  items: SeededItem[];
  /** Its Service Records, oldest first, each completing the items it names. */
  records: SeededRecord[];
};

type SeededItem = Omit<MaintenanceItemCreate, "vehicleId" | "lastDoneDate" | "dueDate"> & {
  lastDoneDaysAgo?: number;
  dueDaysAgo?: number;
};

type SeededRecord = Omit<ServiceRecordCreate, "vehicleId" | "date" | "maintenanceItemIds"> & {
  daysAgo: number;
  items: string[];
};

const vehicles: SeededVehicle[] = [
  {
    details: {
      name: "Blue Civic",
      year: 2019,
      make: "Honda",
      model: "Civic",
      vin: "2HGFC2F69KH512345",
      licensePlate: "CO 4KX-219",
      purchaseDate: "2021-06-15",
      purchasePriceCents: 1_850_000,
    },
    archived: false,
    // Read recently: no stale-mileage prompt.
    readings: [
      [95, 41_120],
      [64, 42_030],
      [33, 42_910],
      [6, 43_760],
    ],
    items: [
      // Last done by the service 120 days ago at 39,000, so due at 44,000 miles, 240 away: Due Soon.
      { name: "Oil change", repeat: "from_completion", intervalMonths: 6, intervalMiles: 5_000 },
      { name: "Tire rotation", repeat: "from_completion", intervalMiles: 7_500 },
      // Fell due 245 days ago; renewing it moved that on a year.
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDaysAgo: 245 },
      { name: "Airbag recall", repeat: "one_time", dueDaysAgo: -60 },
    ],
    records: [
      { daysAgo: 245, mileage: 37_850, costCents: 9_800, shop: "Colorado DMV", items: ["Registration renewal"] },
      {
        daysAgo: 120,
        mileage: 39_000,
        costCents: 18_950,
        shop: "Main St Auto",
        notes: "Synthetic 0W-20",
        items: ["Oil change", "Tire rotation"],
      },
      // A one-off repair, completing no item.
      { daysAgo: 64, mileage: 42_030, costCents: 41_200, shop: "Main St Auto", notes: "Replaced alternator", items: [] },
    ],
  },
  {
    details: { name: "Work truck", year: 2016, make: "Ford", model: "F-150", licensePlate: "CO 9TR-501" },
    archived: false,
    // Last read 47 days ago: the stale-mileage prompt shows.
    readings: [
      [170, 118_400],
      [108, 120_150],
      [47, 121_600],
    ],
    items: [
      // Due at 121,000 miles, passed at the last reading: Overdue.
      {
        name: "Oil change",
        repeat: "from_completion",
        intervalMonths: 6,
        intervalMiles: 5_000,
        lastDoneDaysAgo: 150,
        lastDoneMileage: 116_000,
      },
      // Fell due 10 days ago: Overdue.
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDaysAgo: 10 },
      // Due date set directly over the calculated one (300 days ago + 12 months), 20 days away: Due Soon.
      { name: "Cabin air filter", repeat: "from_completion", intervalMonths: 12, lastDoneDaysAgo: 300, dueDaysAgo: -20 },
      { name: "Tailgate latch", repeat: "one_time", dueDaysAgo: 90, lastDoneDaysAgo: 95, lastDoneMileage: 117_900 },
    ],
    records: [],
  },
  {
    details: { name: "Old Corolla", year: 2008, make: "Toyota", model: "Corolla", purchaseDate: "2012-03-02" },
    archived: true,
    readings: [
      [600, 182_300],
      [420, 186_900],
    ],
    // Long past, but an archived Vehicle has nothing due.
    items: [{ name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDaysAgo: 400 }],
    records: [],
  },
];

/** "YYYY-MM-DD" for the day `daysAgo` days before `today` (after it, if negative). */
function daysBefore(today: Date, daysAgo: number) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * The demo user's Vehicles: two active, one read recently and one with stale mileage, and one archived. Their
 * Maintenance Items cover each repeat mode, the manual override and a done one-time item, with some Due Soon
 * and some Overdue. The Civic's Service Records include one completing several items and a one-off repair.
 */
export const seedVehicles: SeedPart = async ({ db, userId, today }) => {
  const dateFor = (daysAgo: number | undefined) => (daysAgo === undefined ? null : daysBefore(today, daysAgo));
  for (const { details, archived, readings, items, records } of vehicles) {
    const vehicle = await createVehicle(db, userId, details);
    for (const [daysAgo, mileage] of readings) {
      await createMileageReading(db, userId, { vehicleId: vehicle.id, date: daysBefore(today, daysAgo), mileage });
    }
    const itemIds = new Map<string, string>();
    for (const { lastDoneDaysAgo, dueDaysAgo, ...item } of items) {
      const created = await createMaintenanceItem(db, userId, {
        ...item,
        vehicleId: vehicle.id,
        lastDoneDate: dateFor(lastDoneDaysAgo),
        dueDate: dateFor(dueDaysAgo),
      });
      if (isFailure(created)) throw new Error(`Seeding ${item.name}: ${created.error}`);
      itemIds.set(item.name, created.id);
    }
    for (const { daysAgo, items: names, ...record } of records) {
      await createServiceRecord(db, userId, {
        ...record,
        vehicleId: vehicle.id,
        date: daysBefore(today, daysAgo),
        maintenanceItemIds: names.map((name) => itemIds.get(name)!),
      });
    }
    if (archived) await updateVehicle(db, userId, vehicle.id, { archived: true });
  }
};
