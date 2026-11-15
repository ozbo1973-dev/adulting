"use client";

import type { MileageReading, VehicleWithReadings } from "@adulting/api";
import { formatCalendarDate, staleMileageDays } from "@adulting/shared";
import { mileageReadingCreateSchema, mileageReadingUpdateSchema } from "@adulting/validation";
import { useId } from "react";
import { FormDialog } from "@/components/forms/form-dialog";
import { FormMessage } from "@/components/forms/form-message";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { formFields } from "@/lib/form-fields";
import { formatMileage } from "./vehicle-text";

/** The date and mileage fields of a reading form, as the API takes them. */
function readingFields(form: HTMLFormElement) {
  const { text, whole } = formFields(form);
  return { date: text("date"), mileage: whole("mileage") };
}

/** Records a reading for `vehicleId`; resets the form once it's saved. */
function useRecordReading(vehicleId: string) {
  const action = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const saved = await action.submit(mileageReadingCreateSchema, { vehicleId, ...readingFields(form) }, (json) =>
      getApiClient().api.v1["mileage-readings"].$post({ json }),
    );
    if (saved) form.reset();
  }

  return { ...action, onSubmit };
}

/**
 * A Vehicle's latest mileage, a prompt to update it once it's stale (an active Vehicle's only), and its
 * Mileage Readings, newest first, added and edited in a dialog.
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
              No mileage yet. Record a reading below.
            </EmptyState>
          )}
          {staleDays !== undefined && <StaleMileagePrompt vehicleId={vehicle.id} days={staleDays} today={today} />}
          <div>
            <NewReadingDialog vehicleId={vehicle.id} today={today} />
          </div>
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

/** The date and mileage inputs of the add and edit dialogs, prefilled from `reading` when editing. */
function ReadingInputs({ idPrefix, reading, today }: { idPrefix: string; reading?: MileageReading; today: string }) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-date`}>Date</Label>
        <Input
          id={`${idPrefix}-date`}
          name="date"
          type="date"
          defaultValue={reading?.date ?? today}
          max={today}
          className="sm:w-44"
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-mileage`}>Mileage</Label>
        <Input
          id={`${idPrefix}-mileage`}
          name="mileage"
          inputMode="numeric"
          placeholder="e.g. 43,760"
          defaultValue={reading?.mileage}
        />
      </div>
    </>
  );
}

/** A button that opens the add-Mileage Reading dialog, dated today each time it opens. */
function NewReadingDialog({ vehicleId, today }: { vehicleId: string; today: string }) {
  return (
    <FormDialog
      title="Record a mileage reading"
      submitLabel="Add"
      trigger={<Button>Record a reading</Button>}
      save={(form, submit) =>
        submit(mileageReadingCreateSchema, { vehicleId, ...readingFields(form) }, (json) =>
          getApiClient().api.v1["mileage-readings"].$post({ json }),
        )
      }
    >
      <ReadingInputs idPrefix="new-reading" today={today} />
    </FormDialog>
  );
}

function ReadingRow({ reading, today }: { reading: MileageReading; today: string }) {
  const { run, error, pending } = useApiAction();
  const param = { id: reading.id };
  const editTitle = `Edit the reading for ${formatCalendarDate(reading.date)}`;

  return (
    <TableRow>
      <TableCell className="text-muted-foreground">{formatCalendarDate(reading.date)}</TableCell>
      <TableCell className="text-right font-medium tabular-nums">{formatMileage(reading.mileage)}</TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <FormDialog
            title={editTitle}
            trigger={
              <Button variant="ghost" size="sm" aria-label={editTitle}>
                Edit
              </Button>
            }
            save={(form, submit) =>
              submit(mileageReadingUpdateSchema, readingFields(form), (json) =>
                getApiClient().api.v1["mileage-readings"][":id"].$patch({ param, json }),
              )
            }
          >
            <ReadingInputs idPrefix={`edit-${reading.id}`} reading={reading} today={today} />
          </FormDialog>
          <DeleteButton
            confirmation={`Delete the mileage reading for ${formatCalendarDate(reading.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1["mileage-readings"][":id"].$delete({ param }))}
          />
        </div>
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
    </TableRow>
  );
}
