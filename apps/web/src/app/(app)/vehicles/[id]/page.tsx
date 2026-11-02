import {
  getAppointment,
  getPreferences,
  getVehicle,
  listMaintenanceItems,
  listServiceRecords,
  type Vehicle,
} from "@adulting/api";
import { calendarDateIn, formatCalendarDate, formatCents } from "@adulting/shared";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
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
    <PageContent>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {vehicle.name}
            {vehicle.archived && <Badge variant="secondary">archived</Badge>}
          </span>
        }
        description={description}
      />
      {vehicle.archived && (
        <p role="status" className="rounded-xl border border-dashed bg-muted/50 p-4 text-sm text-muted-foreground">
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
    </PageContent>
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm [&_dd]:min-w-0 [&_dd]:break-words">
      {known.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
