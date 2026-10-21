"use client";

import type { Vehicle } from "@adulting/api";
import { textFromCents } from "@adulting/shared";
import { VEHICLE_NAME_MAX_LENGTH, vehicleCreateSchema, vehicleUpdateSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { useApiAction } from "@/components/finance/use-api-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { vehicleFields } from "./vehicle-text";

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

/** Adds a Vehicle; only its name is needed. */
export function NewVehicleForm() {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = vehicleCreateSchema.safeParse(vehicleFields(form));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.vehicles.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
      <span className="text-sm font-medium">Add a vehicle</span>
      <VehicleInputs idPrefix="new-vehicle" />
      <div>
        <Button type="submit" disabled={pending}>
          Add vehicle
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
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
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-6 text-card-foreground">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Details</h2>
        {!editing && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Edit details
          </Button>
        )}
      </div>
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
    </section>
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
