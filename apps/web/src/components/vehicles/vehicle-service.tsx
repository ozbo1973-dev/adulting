"use client";

import type { MaintenanceItem, ServiceRecord } from "@adulting/api";
import { formatCalendarDate, formatCents, textFromCents } from "@adulting/shared";
import {
  SERVICE_RECORD_NOTES_MAX_LENGTH,
  SERVICE_RECORD_SHOP_MAX_LENGTH,
  serviceRecordCreateSchema,
  serviceRecordUpdateSchema,
} from "@adulting/validation";
import { useRouter } from "next/navigation";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { formatMileage, serviceRecordFields, type ServiceRecordDraft } from "./vehicle-text";

type Items = Pick<MaintenanceItem, "id" | "name">[];

/**
 * A Vehicle's service history, newest first, added and edited in a dialog; a logged service completes the
 * Maintenance Items of `items` ticked in it. With a `draft`, the dialog to log one starts open and filled in from it.
 */
export function VehicleService({
  vehicleId,
  records,
  items,
  today,
  draft,
}: {
  vehicleId: string;
  records: ServiceRecord[];
  items: Items;
  today: string;
  draft?: ServiceRecordDraft;
}) {
  return (
    <Card role="region" aria-labelledby="service-history">
      <CardHeader>
        <CardTitle>
          <h2 id="service-history" className="text-lg">
            Service history
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {records.length === 0 ? (
          <EmptyState>
            No service records yet. Log one below.
          </EmptyState>
        ) : (
          <Table aria-label="Service records">
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Mileage</TableHead>
                <TableHead className="text-right">Cost</TableHead>
                <TableHead>Items completed</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((record) => (
                <RecordRow key={record.id} record={record} items={items} today={today} />
              ))}
            </TableBody>
          </Table>
        )}
        <div id="log-service">
          <NewRecordDialog vehicleId={vehicleId} items={items} today={today} draft={draft} />
        </div>
      </CardContent>
    </Card>
  );
}

function RecordRow({ record, items, today }: { record: ServiceRecord; items: Items; today: string }) {
  const { run, error, pending } = useApiAction();
  const param = { id: record.id };
  const label = `Service on ${formatCalendarDate(record.date)}`;
  const editTitle = `Edit ${label}`;

  return (
    <TableRow aria-label={label}>
      <TableCell className="font-medium">{formatCalendarDate(record.date)}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{formatMileage(record.mileage)}</TableCell>
      <TableCell className="text-right tabular-nums">
        {record.costCents !== null && formatCents(record.costCents)}
      </TableCell>
      <TableCell className="whitespace-normal">
        {record.maintenanceItems.length === 0
          ? "No maintenance items completed"
          : record.maintenanceItems.map((item) => item.name).join(", ")}
      </TableCell>
      <TableCell className="whitespace-normal text-muted-foreground">{record.shop}</TableCell>
      <TableCell className="whitespace-normal text-muted-foreground">{record.notes}</TableCell>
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
              submit(serviceRecordUpdateSchema, serviceRecordFields(form), (json) =>
                getApiClient().api.v1["service-records"][":id"].$patch({ param, json }),
              )
            }
          >
            <RecordInputs idPrefix={`edit-${record.id}`} record={record} items={items} today={today} />
            <p className="text-sm text-muted-foreground">
              Ticking an item completes it. Unticking one leaves it as it is.
            </p>
          </FormDialog>
          <DeleteButton
            confirmation={`Delete the service on ${formatCalendarDate(record.date)}? The items it completed stay as they are.`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1["service-records"][":id"].$delete({ param }))}
          />
        </div>
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
    </TableRow>
  );
}

/**
 * A button that opens the dialog to log a Service Record. With a `draft`, from an Appointment's "Log service
 * record", the dialog starts open and filled in from it, and logging it drops the draft from the URL.
 */
function NewRecordDialog({
  vehicleId,
  items,
  today,
  draft,
}: {
  vehicleId: string;
  items: Items;
  today: string;
  draft?: ServiceRecordDraft;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(draft !== undefined);

  return (
    <FormDialog
      title="Log a service record"
      submitLabel="Log service record"
      trigger={<Button>Log a service record</Button>}
      open={open}
      onOpenChange={setOpen}
      save={async (form, submit) => {
        const saved = await submit(serviceRecordCreateSchema, { vehicleId, ...serviceRecordFields(form) }, (json) =>
          getApiClient().api.v1["service-records"].$post({ json }),
        );
        if (saved && draft) router.replace(`/vehicles/${vehicleId}`, { scroll: false });
        return saved;
      }}
    >
      {draft && (
        <p className="text-sm text-muted-foreground">
          For your appointment, {draft.from}. Check it and add the mileage.
        </p>
      )}
      <RecordInputs idPrefix="new-record" items={items} today={today} draft={draft} />
      <p className="text-sm text-muted-foreground">
        Each item ticked is next due from this service. Log a renewal here too, with the fee as the cost.
      </p>
    </FormDialog>
  );
}

/** The fields of a Service Record form, with a box to tick for each item it completes; `idPrefix` keeps ids unique. */
function RecordInputs({
  idPrefix,
  record,
  items,
  today,
  draft,
}: {
  idPrefix: string;
  record?: ServiceRecord;
  items: Items;
  today: string;
  draft?: ServiceRecordDraft;
}) {
  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${idPrefix}-${name}`}>{label}</Label>
      <Input id={`${idPrefix}-${name}`} name={name} {...props} />
    </div>
  );
  const completed = new Set(record?.maintenanceItems.map((item) => item.id) ?? draft?.maintenanceItemIds);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {field("date", "Date", { type: "date", defaultValue: record?.date ?? draft?.date ?? today, max: today })}
      {field("mileage", "Mileage at service", { defaultValue: record?.mileage ?? "", inputMode: "numeric", placeholder: "e.g. 43,760" })}
      {field("cost", "Cost (optional)", {
        defaultValue: record?.costCents == null ? "" : textFromCents(record.costCents),
        inputMode: "decimal",
        placeholder: "e.g. 89.95",
      })}
      {field("shop", "Shop (optional)", {
        defaultValue: record?.shop ?? draft?.shop ?? "",
        maxLength: SERVICE_RECORD_SHOP_MAX_LENGTH,
        placeholder: "e.g. Main St Auto",
      })}
      <div className="sm:col-span-2">
        {field("notes", "Notes (optional)", {
          defaultValue: record?.notes ?? "",
          maxLength: SERVICE_RECORD_NOTES_MAX_LENGTH,
        })}
      </div>
      {items.length > 0 && (
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">Maintenance items completed</legend>
          {items.map((item) => (
            <label key={item.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="maintenanceItemIds"
                value={item.id}
                defaultChecked={completed.has(item.id)}
                className="size-4 accent-primary"
              />
              {item.name}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
