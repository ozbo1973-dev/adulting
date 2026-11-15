"use client";

import type { MaintenanceItem } from "@adulting/api";
import { MAINTENANCE_REPEATS, formatCalendarDate, type MaintenanceRepeat } from "@adulting/shared";
import {
  MAINTENANCE_ITEM_NAME_MAX_LENGTH,
  maintenanceItemCreateSchema,
  maintenanceItemUpdateSchema,
} from "@adulting/validation";
import Link from "next/link";
import { useState } from "react";
import { FormDialog } from "@/components/forms/form-dialog";
import { FormMessage } from "@/components/forms/form-message";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { DueStatusBadge } from "@/components/due-status/due-status-badge";
import {
  maintenanceItemFields,
  nextDueDescription,
  repeatLabels,
  scheduleDescription,
} from "./vehicle-text";

/** A Vehicle's Maintenance Items with when each is next due and where it stands, added and edited in a dialog. */
export function VehicleMaintenance({ vehicleId, items }: { vehicleId: string; items: MaintenanceItem[] }) {
  return (
    <Card role="region" aria-labelledby="maintenance">
      <CardHeader>
        <CardTitle>
          <h2 id="maintenance" className="text-lg">
            Maintenance
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {items.length === 0 ? (
          <EmptyState>
            Nothing to keep up with yet. Add an item below.
          </EmptyState>
        ) : (
          <ul aria-label="Maintenance items" className="flex flex-col divide-y">
            {items.map((item) => (
              <ItemRow key={item.id} item={item} />
            ))}
          </ul>
        )}
        <div>
          <NewItemDialog vehicleId={vehicleId} />
        </div>
      </CardContent>
    </Card>
  );
}

function ItemRow({ item }: { item: MaintenanceItem }) {
  const { run, error, pending } = useApiAction();
  const param = { id: item.id };
  const due = nextDueDescription(item);

  return (
    // Reminder emails link here.
    <li id={`maintenance-item-${item.id}`} aria-label={item.name} className="flex scroll-mt-4 flex-col gap-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{item.name}</span>
            {item.status !== null && <DueStatusBadge status={item.status} />}
          </div>
          <span className="text-sm text-muted-foreground">{scheduleDescription(item)}</span>
          {item.nextDue === null ? (
            item.lastDoneDate && (
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                Done {formatCalendarDate(item.lastDoneDate)}
                {/* Undoes a completion logged by mistake, which taking it out of its Service Record doesn't. */}
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      getApiClient().api.v1["maintenance-items"][":id"].$patch({
                        param,
                        json: { lastDoneDate: null, lastDoneMileage: null },
                      }),
                    )
                  }
                >
                  Mark not done
                </Button>
              </span>
            )
          ) : (
            <span className="text-sm">
              {due ? `Next due ${due}` : "Enter when it was last done, or when it's next due."}
              {item.nextDue.overridden && <span className="text-muted-foreground"> (set directly)</span>}
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {/* Nothing's due on an archived Vehicle (no status) or a done one-time item. */}
          {item.status !== null && item.status !== "done" && (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/appointments?schedule=${item.id}#new-appointment`} aria-label={`Schedule ${item.name}`}>
                Schedule
              </Link>
            </Button>
          )}
          <FormDialog
            title={`Edit ${item.name}`}
            trigger={
              <Button variant="ghost" size="sm" aria-label={`Edit ${item.name}`}>
                Edit
              </Button>
            }
            save={(form, submit) =>
              submit(maintenanceItemUpdateSchema, maintenanceItemFields(form), (json) =>
                getApiClient().api.v1["maintenance-items"][":id"].$patch({ param, json }),
              )
            }
          >
            <ItemInputs idPrefix={`edit-${item.id}`} item={item} />
          </FormDialog>
          <DeleteButton
            confirmation={`Delete ${item.name}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1["maintenance-items"][":id"].$delete({ param }))}
          />
        </div>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

/** A button that opens the add-Maintenance Item dialog, its fields starting afresh each time. */
function NewItemDialog({ vehicleId }: { vehicleId: string }) {
  return (
    <FormDialog
      title="Add a maintenance item"
      submitLabel="Add item"
      trigger={<Button>Add maintenance item</Button>}
      save={(form, submit) =>
        submit(maintenanceItemCreateSchema, { vehicleId, ...maintenanceItemFields(form) }, (json) =>
          getApiClient().api.v1["maintenance-items"].$post({ json }),
        )
      }
    >
      <ItemInputs idPrefix="new-item" />
    </FormDialog>
  );
}

/**
 * The fields of a Maintenance Item form, showing those its repeat mode uses; `idPrefix` keeps ids unique.
 * Repeating from completion, a next due date or mileage given is the manual override.
 */
function ItemInputs({ idPrefix, item }: { idPrefix: string; item?: MaintenanceItem }) {
  const [repeat, setRepeat] = useState<MaintenanceRepeat>(item?.repeat ?? "from_completion");
  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${idPrefix}-${name}`}>{label}</Label>
      <Input id={`${idPrefix}-${name}`} name={name} {...props} />
    </div>
  );
  const months = () =>
    field("intervalMonths", "Every (months)", {
      defaultValue: item?.intervalMonths ?? "",
      inputMode: "numeric",
      placeholder: "e.g. 6",
    });
  const mileage = (name: "intervalMiles" | "lastDoneMileage" | "dueMileage", label: string, placeholder: string) =>
    field(name, label, { defaultValue: item?.[name] ?? "", inputMode: "numeric", placeholder });
  const date = (name: "lastDoneDate" | "dueDate", label: string) =>
    field(name, label, { type: "date", defaultValue: item?.[name] ?? "" });

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {field("name", "Item", {
        defaultValue: item?.name,
        placeholder: "e.g. Oil change",
        maxLength: MAINTENANCE_ITEM_NAME_MAX_LENGTH,
      })}
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-repeat`}>Repeats</Label>
        <NativeSelect
          id={`${idPrefix}-repeat`}
          name="repeat"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value as MaintenanceRepeat)}
        >
          {MAINTENANCE_REPEATS.map((mode) => (
            <option key={mode} value={mode}>
              {repeatLabels[mode]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {repeat === "from_completion" && (
        <>
          {months()}
          {mileage("intervalMiles", "Every (miles)", "e.g. 5,000")}
          {date("lastDoneDate", "Last done")}
          {mileage("lastDoneMileage", "Last done at (miles)", "e.g. 41,200")}
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Next due is worked out from when it was last done. Set it here to override that until it&rsquo;s next done.
          </p>
          {date("dueDate", "Next due date (optional)")}
          {mileage("dueMileage", "Next due at miles (optional)", "e.g. 46,200")}
        </>
      )}
      {repeat === "fixed_date" && (
        <>
          {months()}
          {date("dueDate", "Next due date")}
        </>
      )}
      {repeat === "one_time" && (
        <>
          {date("dueDate", "Due date")}
          {mileage("dueMileage", "Due at (miles)", "e.g. 50,000")}
        </>
      )}
    </div>
  );
}
