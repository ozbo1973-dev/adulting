import type { VehicleCreate } from "@adulting/validation";
import { createMileageReading, createVehicle, updateVehicle } from "../vehicles";
import type { SeedPart } from ".";

type SeededVehicle = {
  details: VehicleCreate;
  archived: boolean;
  /** Each reading as how many days before the seed runs, and the odometer then. */
  readings: [daysAgo: number, mileage: number][];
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
  },
  {
    details: { name: "Old Corolla", year: 2008, make: "Toyota", model: "Corolla", purchaseDate: "2012-03-02" },
    archived: true,
    readings: [
      [600, 182_300],
      [420, 186_900],
    ],
  },
];

/** "YYYY-MM-DD" for the day `daysAgo` days before `today`. */
function daysBefore(today: Date, daysAgo: number) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The demo user's Vehicles: two active, one read recently and one with stale mileage, and one archived. */
export const seedVehicles: SeedPart = async ({ db, userId, today }) => {
  for (const { details, archived, readings } of vehicles) {
    const vehicle = await createVehicle(db, userId, details);
    for (const [daysAgo, mileage] of readings) {
      await createMileageReading(db, userId, { vehicleId: vehicle.id, date: daysBefore(today, daysAgo), mileage });
    }
    if (archived) await updateVehicle(db, userId, vehicle.id, { archived: true });
  }
};
