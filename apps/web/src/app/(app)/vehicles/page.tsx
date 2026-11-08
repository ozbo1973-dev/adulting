import { listVehicles, type Vehicle } from "@adulting/api";
import { formatCalendarDate } from "@adulting/shared";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ArchiveButton, NewVehicleForm } from "@/components/vehicles/vehicle-form";
import { EmptyState } from "@/components/empty-state";
import { formatMileage, vehicleDescription } from "@/components/vehicles/vehicle-text";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function VehiclesPage() {
  const { user, household } = await requireSession();
  const caller = { userId: user.id, householdId: household.id };
  const db = getDb();
  const [active, archived] = await Promise.all([
    listVehicles(db, caller, { archived: false }),
    listVehicles(db, caller, { archived: true }),
  ]);

  return (
    <PageContent>
      <PageHeader title="Vehicles" />
      {active.length === 0 ? (
        <EmptyState>
          No vehicles yet. Add your car, truck or motorcycle below.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <ul aria-label="Active vehicles" className="flex flex-col divide-y">
            {active.map((vehicle) => (
              <VehicleRow key={vehicle.id} vehicle={vehicle} />
            ))}
          </ul>
        </Card>
      )}
      <NewVehicleForm />
      {archived.length > 0 && (
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg">Archived</h2>
            </CardTitle>
            <CardDescription>Archived vehicles keep their history but have nothing due.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul aria-label="Archived vehicles" className="flex flex-col divide-y">
              {archived.map((vehicle) => (
                <VehicleRow key={vehicle.id} vehicle={vehicle} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </PageContent>
  );
}

function VehicleRow({ vehicle }: { vehicle: Vehicle }) {
  const description = vehicleDescription(vehicle);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 in-data-[slot=card-content]:px-0">
      <div className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/vehicles/${vehicle.id}`} className="font-medium underline-offset-4 hover:underline">
            {vehicle.name}
          </Link>
          {vehicle.archived && <Badge variant="secondary">archived</Badge>}
        </div>
        {description && <span className="text-sm text-muted-foreground">{description}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground tabular-nums">
          {vehicle.latestMileage
            ? `${formatMileage(vehicle.latestMileage.mileage)} as of ${formatCalendarDate(vehicle.latestMileage.date)}`
            : "No mileage yet"}
        </span>
        {vehicle.archived && <ArchiveButton vehicle={vehicle} />}
      </div>
    </li>
  );
}
