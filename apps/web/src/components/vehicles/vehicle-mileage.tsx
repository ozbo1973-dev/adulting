"use client";

import type { MileageReading, VehicleWithReadings } from "@adulting/api";
import { formatCalendarDate, staleMileageDays } from "@adulting/shared";
import { mileageReadingCreateSchema, mileageReadingUpdateSchema } from "@adulting/validation";
import { useId, useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { DeleteButton } from "@/components/finance/delete-button";
import { useApiAction } from "@/components/finance/use-api-action";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { formatMileage, mileageFromText } from "./vehicle-text";

/** The date and mileage fields of a reading form, as the API takes them. */
function readingFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return { date: data.get("date"), mileage: mileageFromText(String(data.get("mileage") ?? "")) };
}

/** Records a reading for `vehicleId`; resets the form once it's saved. */
function useRecordReading(vehicleId: string) {
  const action = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = mileageReadingCreateSchema.safeParse({ vehicleId, ...readingFields(form) });
    if (!parsed.success) {
      action.setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await action.run(() => getApiClient().api.v1["mileage-readings"].$post({ json: parsed.data }))) form.reset();
  }

  return { ...action, onSubmit };
}

/**
 * A Vehicle's latest mileage, a prompt to update it once it's stale (an active Vehicle's only), and its
 * Mileage Readings, newest first, changed in place.
 */
export function VehicleMileage({ vehicle, today }: { vehicle: VehicleWithReadings; today: string }) {
  const latest = vehicle.latestMileage;
  // An archived Vehicle has nothing due, so it isn't asked for mileage.
  const staleDays = latest && !vehicle.archived ? staleMileageDays(latest, today) : undefined;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg">Mileage</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {latest ? (
            <div className="flex flex-col gap-1">
              <p className="text-3xl font-semibold tabular-nums">{formatMileage(latest.mileage)}</p>
              <p className="text-sm text-muted-foreground">As of {formatCalendarDate(latest.date)}</p>
            </div>
          ) : (
            <EmptyState>
              No mileage yet. Add a reading below.
            </EmptyState>
          )}
          {staleDays !== undefined && <StaleMileagePrompt vehicleId={vehicle.id} days={staleDays} today={today} />}
          <NewReadingForm vehicleId={vehicle.id} today={today} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg">Mileage history</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {vehicle.readings.length === 0 ? (
            <EmptyState>
              No mileage recorded for this vehicle yet.
            </EmptyState>
          ) : (
            <Table aria-label="Mileage readings">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Mileage</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vehicle.readings.map((reading) => (
                  <ReadingRow key={reading.id} reading={reading} today={today} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

/**
 * "Mileage last updated N days ago", with a field to record today's mileage there and then; named for the Vehicle
 * where it's one of several, as on the dashboard.
 */
export function StaleMileagePrompt({
  vehicleId,
  vehicleName,
  days,
  today,
}: {
  vehicleId: string;
  vehicleName?: string;
  days: number;
  today: string;
}) {
  const { onSubmit, error, pending } = useRecordReading(vehicleId);
  const id = useId();

  return (
    <Card role="region" aria-labelledby={`${id}-heading`} className="border-dashed py-4 text-sm shadow-none">
      <CardContent className="flex flex-col gap-2 px-4">
        <h2 id={`${id}-heading`} className="font-semibold">
          {vehicleName === undefined
            ? `Mileage last updated ${days} days ago`
            : `${vehicleName}: mileage last updated ${days} days ago`}
        </h2>
        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
          <input type="hidden" name="date" value={today} />
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor={`${id}-mileage`}>Today&rsquo;s mileage</Label>
            <Input id={`${id}-mileage`} name="mileage" inputMode="numeric" placeholder="e.g. 43,760" />
          </div>
          <Button type="submit" size="sm" disabled={pending}>
            Update mileage
          </Button>
        </form>
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </CardContent>
    </Card>
  );
}

function NewReadingForm({ vehicleId, today }: { vehicleId: string; today: string }) {
  const { onSubmit, error, pending } = useRecordReading(vehicleId);

  return (
    <Card className="border-dashed py-4 shadow-none">
      <CardContent className="px-4">
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <span className="text-sm font-medium">Record a mileage reading</span>
          <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-reading-date">Date</Label>
              <Input id="new-reading-date" name="date" type="date" defaultValue={today} max={today} className="sm:w-44" />
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="new-reading-mileage">Mileage</Label>
              <Input id="new-reading-mileage" name="mileage" inputMode="numeric" placeholder="e.g. 43,760" />
            </div>
            <Button type="submit" disabled={pending}>
              Add
            </Button>
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </form>
      </CardContent>
    </Card>
  );
}

function ReadingRow({ reading, today }: { reading: MileageReading; today: string }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: reading.id };

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = mileageReadingUpdateSchema.safeParse(readingFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1["mileage-readings"][":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  const message = error && <FormMessage tone="error">{error}</FormMessage>;

  return editing ? (
    <TableRow>
      <TableCell colSpan={3} className="whitespace-normal">
        <form onSubmit={onSave} className="flex flex-wrap gap-2 sm:flex-nowrap">
          <Input name="date" type="date" aria-label="Date" defaultValue={reading.date} max={today} className="sm:w-44" />
          <Input name="mileage" aria-label="Mileage" inputMode="numeric" defaultValue={reading.mileage} autoFocus />
          <Button type="submit" size="sm" disabled={pending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
        {message}
      </TableCell>
    </TableRow>
  ) : (
    <TableRow>
      <TableCell className="text-muted-foreground">{formatCalendarDate(reading.date)}</TableCell>
      <TableCell className="text-right font-medium tabular-nums">{formatMileage(reading.mileage)}</TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <DeleteButton
            confirmation={`Delete the mileage reading for ${formatCalendarDate(reading.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1["mileage-readings"][":id"].$delete({ param }))}
          />
        </div>
        {message}
      </TableCell>
    </TableRow>
  );
}
