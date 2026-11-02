"use client";

import type { Vehicle } from "@adulting/api";
import { SUGGESTED_MAINTENANCE_ITEMS, textFromCents, type MaintenanceSuggestion } from "@adulting/shared";
import { VEHICLE_NAME_MAX_LENGTH, vehicleCreateSchema, vehicleUpdateSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { useApiAction } from "@/components/finance/use-api-action";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { startingItems, suggestionField, vehicleFields } from "./vehicle-text";

/** The name, identifying details and purchase information of a Vehicle form; `idPrefix` keeps ids unique. */
function VehicleInputs({ idPrefix, vehicle }: { idPrefix: string; vehicle?: Vehicle }) {
  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${idPrefix}-${name}`}>{label}</Label>
      <Input id={`${idPrefix}-${name}`} name={name} {...props} />
    </div>
  );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        {field("name", "Name", {
          defaultValue: vehicle?.name,
          placeholder: "e.g. Blue Civic",
          maxLength: VEHICLE_NAME_MAX_LENGTH,
        })}
      </div>
      {field("year", "Year", { defaultValue: vehicle?.year ?? "", inputMode: "numeric", placeholder: "e.g. 2019" })}
      {field("make", "Make", { defaultValue: vehicle?.make ?? "", placeholder: "e.g. Honda" })}
      {field("model", "Model", { defaultValue: vehicle?.model ?? "", placeholder: "e.g. Civic" })}
      {field("licensePlate", "License plate", { defaultValue: vehicle?.licensePlate ?? "" })}
      {field("vin", "VIN", { defaultValue: vehicle?.vin ?? "", maxLength: 17 })}
      {field("purchaseDate", "Purchase date", { type: "date", defaultValue: vehicle?.purchaseDate ?? "" })}
      {field("purchasePrice", "Purchase price", {
        defaultValue: vehicle?.purchasePriceCents === null || !vehicle ? "" : textFromCents(vehicle.purchasePriceCents),
        inputMode: "decimal",
        placeholder: "e.g. 18,500",
      })}
    </div>
  );
}

/**
 * The suggested starting list of Maintenance Items, each at a typical interval the user can change; only the
 * ticked ones are added. One on a fixed date asks for the date it next falls due.
 */
function StartingList() {
  const id = (index: number, field: string) => `new-vehicle-${suggestionField(index, field)}`;
  const intervalInput = (index: number, field: string, label: string, defaultValue: number | null) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id(index, field)} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id(index, field)}
        name={suggestionField(index, field)}
        defaultValue={defaultValue === null ? "" : defaultValue.toLocaleString("en-US")}
        inputMode="numeric"
        className="w-28"
      />
    </div>
  );
  const suggestionRow = (suggestion: MaintenanceSuggestion, index: number) => (
    <li key={suggestion.name} className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-44 items-center gap-2 self-center text-sm">
        <input
          type="checkbox"
          name={suggestionField(index, "ticked")}
          defaultChecked={suggestion.tickedByDefault}
          className="size-4 accent-primary"
        />
        {suggestion.name}
      </label>
      {intervalInput(index, "intervalMonths", `${suggestion.name} every (months)`, suggestion.intervalMonths)}
      {suggestion.repeat === "from_completion" ? (
        intervalInput(index, "intervalMiles", `${suggestion.name} every (miles)`, suggestion.intervalMiles)
      ) : (
        <div className="flex flex-col gap-1">
          <Label htmlFor={id(index, "dueDate")} className="text-xs text-muted-foreground">
            {suggestion.dueDateLabel}
          </Label>
          <Input id={id(index, "dueDate")} name={suggestionField(index, "dueDate")} type="date" className="w-40" />
        </div>
      )}
    </li>
  );

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Starting maintenance list</legend>
      <p className="text-sm text-muted-foreground">
        Tick what you&rsquo;d like to keep up with; the intervals are typical ones you can change. You can add more
        later.
      </p>
      <ul className="flex flex-col gap-3">{SUGGESTED_MAINTENANCE_ITEMS.map(suggestionRow)}</ul>
    </fieldset>
  );
}

/** Adds a Vehicle, with the Maintenance Items ticked from the starting list; only its name is needed. */
export function NewVehicleForm() {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const maintenanceItems = startingItems(new FormData(form), SUGGESTED_MAINTENANCE_ITEMS);
    const parsed = vehicleCreateSchema.safeParse({ ...vehicleFields(form), maintenanceItems });
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      // An item's issue is named after the item, e.g. "Registration renewal: Enter the date it next falls due".
      const [field, index] = issue?.path ?? [];
      const item = field === "maintenanceItems" && typeof index === "number" ? maintenanceItems[index] : undefined;
      setError(item ? `${item.name}: ${issue?.message}` : issue?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.vehicles.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <Card className="border-dashed">
      <CardHeader>
        <CardTitle>Add a vehicle</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <VehicleInputs idPrefix="new-vehicle" />
          <StartingList />
          <div>
            <Button type="submit" disabled={pending}>
              Add vehicle
            </Button>
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </form>
      </CardContent>
    </Card>
  );
}

/** A Vehicle's details, editable in place. */
export function VehicleDetails({ vehicle, children }: { vehicle: Vehicle; children: React.ReactNode }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = vehicleUpdateSchema.safeParse(vehicleFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    const param = { id: vehicle.id };
    if (await run(() => getApiClient().api.v1.vehicles[":id"].$patch({ param, json: parsed.data }))) setEditing(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-lg">Details</h2>
        </CardTitle>
        {!editing && (
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit details
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {editing ? (
          <form onSubmit={onSave} className="flex flex-col gap-3">
            <VehicleInputs idPrefix="edit-vehicle" vehicle={vehicle} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                Save
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          children
        )}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </CardContent>
    </Card>
  );
}

/** Archives a Vehicle, or brings an archived one back. */
export function ArchiveButton({ vehicle }: { vehicle: Pick<Vehicle, "id" | "name" | "archived"> }) {
  const { run, error, pending } = useApiAction();
  const archive = !vehicle.archived;

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={`${archive ? "Archive" : "Unarchive"} ${vehicle.name}`}
        onClick={() =>
          void run(() =>
            getApiClient().api.v1.vehicles[":id"].$patch({ param: { id: vehicle.id }, json: { archived: archive } }),
          )
        }
      >
        {archive ? "Archive" : "Unarchive"}
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
