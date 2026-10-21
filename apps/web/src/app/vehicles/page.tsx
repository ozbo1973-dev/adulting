import { listVehicles, type Vehicle } from "@adulting/api";
import { formatCalendarDate } from "@adulting/shared";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { ArchiveButton, NewVehicleForm } from "@/components/vehicles/vehicle-form";
import { formatMileage, vehicleDescription } from "@/components/vehicles/vehicle-text";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function VehiclesPage() {
  const { user } = await requireSession();
  const db = getDb();
  const [active, archived] = await Promise.all([
    listVehicles(db, user.id, { archived: false }),
    listVehicles(db, user.id, { archived: true }),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Vehicles</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">No vehicles yet. Add your car, truck or motorcycle below.</p>
      ) : (
        <ul aria-label="Active vehicles" className="flex flex-col divide-y rounded-lg border bg-card text-card-foreground">
          {active.map((vehicle) => (
            <VehicleRow key={vehicle.id} vehicle={vehicle} />
          ))}
        </ul>
      )}
      <NewVehicleForm />
      {archived.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Archived</h2>
          <p className="text-sm text-muted-foreground">Archived vehicles keep their history but have nothing due.</p>
          <ul aria-label="Archived vehicles" className="flex flex-col divide-y">
            {archived.map((vehicle) => (
              <VehicleRow key={vehicle.id} vehicle={vehicle} />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function VehicleRow({ vehicle }: { vehicle: Vehicle }) {
  const description = vehicleDescription(vehicle);

  return (
    <li className="flex items-center justify-between gap-4 p-4">
      <div className="flex flex-col">
        <Link href={`/vehicles/${vehicle.id}`} className="font-medium underline-offset-4 hover:underline">
          {vehicle.name}
        </Link>
        {description && <span className="text-sm text-muted-foreground">{description}</span>}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-right text-sm text-muted-foreground tabular-nums">
          {vehicle.latestMileage
            ? `${formatMileage(vehicle.latestMileage.mileage)} as of ${formatCalendarDate(vehicle.latestMileage.date)}`
            : "No mileage yet"}
        </span>
        {vehicle.archived && <ArchiveButton vehicle={vehicle} />}
      </div>
    </li>
  );
}
