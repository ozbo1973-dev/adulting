import {
  getAppointment,
  getPreferences,
  getVehicle,
  listMaintenanceItems,
  listServiceRecords,
  type Vehicle,
} from "@adulting/api";
import { calendarDateIn, formatCalendarDate, formatCents } from "@adulting/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { ArchiveButton, VehicleDetails } from "@/components/vehicles/vehicle-form";
import { VehicleMaintenance } from "@/components/vehicles/vehicle-maintenance";
import { VehicleMileage } from "@/components/vehicles/vehicle-mileage";
import { VehicleService } from "@/components/vehicles/vehicle-service";
import { serviceRecordFromAppointment, vehicleDescription } from "@/components/vehicles/vehicle-text";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function VehiclePage({ params, searchParams }: PageProps<"/vehicles/[id]">) {
  const { user } = await requireSession();
  const db = getDb();
  const vehicle = await getVehicle(db, user.id, (await params).id);
  if (!vehicle) notFound();
  const { fromAppointment } = await searchParams;
  const [{ timeZone }, items, records, appointment] = await Promise.all([
    getPreferences(db, user.id),
    listMaintenanceItems(db, user.id, { vehicleId: vehicle.id }),
    listServiceRecords(db, user.id, { vehicleId: vehicle.id }),
    typeof fromAppointment === "string" ? getAppointment(db, user.id, fromAppointment) : undefined,
  ]);
  const today = calendarDateIn(timeZone ?? "UTC");
  // An Appointment for this Vehicle, marked done, starts the Service Record form; it's logged only when submitted.
  const draft =
    appointment?.vehicle?.id === vehicle.id && appointment.done
      ? serviceRecordFromAppointment(appointment, today)
      : undefined;
  const description = vehicleDescription(vehicle);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <h1 className="text-2xl font-semibold tracking-tight">{vehicle.name}</h1>
          {description && <span className="text-sm text-muted-foreground">{description}</span>}
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/vehicles" className="text-sm underline-offset-4 hover:underline">
            Back to vehicles
          </Link>
        </div>
      </header>
      {vehicle.archived && (
        <p role="status" className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          This vehicle is archived. Its history is kept, but it has nothing due.
        </p>
      )}
      <VehicleDetails vehicle={vehicle}>
        <DetailList vehicle={vehicle} />
      </VehicleDetails>
      <VehicleMaintenance vehicleId={vehicle.id} items={items} />
      <VehicleService vehicleId={vehicle.id} records={records} items={items} today={today} draft={draft} />
      <VehicleMileage vehicle={vehicle} today={today} />
      <div className="flex justify-end">
        <ArchiveButton vehicle={vehicle} />
      </div>
    </main>
  );
}

function DetailList({ vehicle }: { vehicle: Vehicle }) {
  const details: [label: string, value: string | null][] = [
    ["Year", vehicle.year === null ? null : String(vehicle.year)],
    ["Make", vehicle.make],
    ["Model", vehicle.model],
    ["License plate", vehicle.licensePlate],
    ["VIN", vehicle.vin],
    ["Purchased", vehicle.purchaseDate && formatCalendarDate(vehicle.purchaseDate)],
    ["Purchase price", vehicle.purchasePriceCents === null ? null : formatCents(vehicle.purchasePriceCents)],
  ];
  const known = details.filter((detail): detail is [string, string] => detail[1] !== null);

  if (known.length === 0) return <p className="text-sm text-muted-foreground">No details yet.</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {known.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
