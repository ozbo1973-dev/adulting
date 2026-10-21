import type { MaintenanceItemCreate, VehicleCreate } from "@adulting/validation";
import { createMaintenanceItem } from "../maintenance-items";
import { createMileageReading, createVehicle, updateVehicle } from "../vehicles";
import type { SeedPart } from ".";

type SeededVehicle = {
  details: VehicleCreate;
  archived: boolean;
  /** Each reading as how many days before the seed runs, and the odometer then. */
  readings: [daysAgo: number, mileage: number][];
  /** Its Maintenance Items, with each date as how many days before the seed runs (negative for after). */
  items: SeededItem[];
};

type SeededItem = Omit<MaintenanceItemCreate, "vehicleId" | "lastDoneDate" | "dueDate"> & {
  lastDoneDaysAgo?: number;
  dueDaysAgo?: number;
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
      // Due at 44,000 miles, 240 away: Due Soon.
      {
        name: "Oil change",
        repeat: "from_completion",
        intervalMonths: 6,
        intervalMiles: 5_000,
        lastDoneDaysAgo: 120,
        lastDoneMileage: 39_000,
      },
      { name: "Tire rotation", repeat: "from_completion", intervalMiles: 7_500, lastDoneDaysAgo: 40, lastDoneMileage: 42_500 },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDaysAgo: -120 },
      { name: "Airbag recall", repeat: "one_time", dueDaysAgo: -60 },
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
 * and some Overdue.
 */
export const seedVehicles: SeedPart = async ({ db, userId, today }) => {
  const dateFor = (daysAgo: number | undefined) => (daysAgo === undefined ? null : daysBefore(today, daysAgo));
  for (const { details, archived, readings, items } of vehicles) {
    const vehicle = await createVehicle(db, userId, details);
    for (const [daysAgo, mileage] of readings) {
      await createMileageReading(db, userId, { vehicleId: vehicle.id, date: daysBefore(today, daysAgo), mileage });
    }
    for (const { lastDoneDaysAgo, dueDaysAgo, ...item } of items) {
      await createMaintenanceItem(db, userId, {
        ...item,
        vehicleId: vehicle.id,
        lastDoneDate: dateFor(lastDoneDaysAgo),
        dueDate: dateFor(dueDaysAgo),
      });
    }
    if (archived) await updateVehicle(db, userId, vehicle.id, { archived: true });
  }
};
