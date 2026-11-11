import type { AppointmentCreate } from "@adulting/validation";
import { createAppointment, updateAppointment } from "../appointments";
import { isFailure } from "../failure";
import { listMaintenanceItems } from "../maintenance-items";
import { listVehicles } from "../vehicles";
import type { SeedPart } from ".";
import { daysBefore } from "./dates";

type SeededAppointment = Omit<AppointmentCreate, "date" | "vehicleId" | "maintenanceItemId"> & {
  /** How many days before the seed runs (negative for after). */
  daysAgo: number;
  /** The seeded Vehicle it's for, and optionally one of its Maintenance Items. */
  vehicle?: string;
  item?: string;
  cancelled?: boolean;
};

const appointments: SeededAppointment[] = [
  {
    title: "Oil change",
    daysAgo: -7,
    time: "08:30",
    location: "Main St Auto, 412 Main St",
    notes: "Ask them to check the wiper blades.",
    vehicle: "Blue Civic",
    item: "Oil change",
  },
  // For no Vehicle: Appointments aren't only for vehicle upkeep.
  { title: "Dentist cleaning", daysAgo: -12, time: "15:00", location: "Elm Street Dental" },
  { title: "Tire quote", daysAgo: -3, time: "12:15", location: "Discount Tire", vehicle: "Work truck", cancelled: true },
  { title: "Brake inspection", daysAgo: 20, time: "10:00", location: "Main St Auto", vehicle: "Work truck", reminderMinutes: [1440] },
  { title: "Eye exam", daysAgo: 2, time: "16:00", location: "Clear View Optometry", reminderMinutes: [120] },
];

/**
 * The demo user's Appointments, in their Denver time zone: an upcoming oil change for the Civic's Maintenance
 * Item, one for no Vehicle, a cancelled one and two past ones, each with one Reminder (see seedReminders).
 */
export const seedAppointments: SeedPart = async ({ db, userId, householdId, today }) => {
  const caller = { userId, householdId };
  const vehicles = await listVehicles(db, caller, { archived: false });
  const items = await listMaintenanceItems(db, caller, {});
  for (const { daysAgo, vehicle: vehicleName, item: itemName, cancelled, ...appointment } of appointments) {
    const vehicle = vehicles.find((each) => each.name === vehicleName);
    const item = items.find((each) => each.vehicleId === vehicle?.id && each.name === itemName);
    const created = await createAppointment(db, caller, {
      ...appointment,
      date: daysBefore(today, daysAgo),
      vehicleId: vehicle?.id ?? null,
      maintenanceItemId: item?.id ?? null,
    });
    if (isFailure(created)) throw new Error(`Seeding ${appointment.title}: ${created.error}`);
    if (cancelled) await updateAppointment(db, caller, created.id, { cancelled: true });
  }
};
