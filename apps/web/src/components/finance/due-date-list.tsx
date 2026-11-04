"use client";

import type { Collection, DueDate } from "@adulting/api";
import {
  DEFAULT_DUE_DATE_REMINDER_DAYS,
  DUE_DATE_REMINDER_MAX_DAYS,
  centsFromText,
  formatCalendarDate,
  formatCents,
  textFromCents,
} from "@adulting/shared";
import { DUE_DATE_TITLE_MAX_LENGTH, dueDateCreateSchema, dueDateUpdateSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { DeleteButton } from "./delete-button";
import { AccountOptions } from "./transaction-list";
import { useApiAction } from "./use-api-action";

type Collections = { collections: Collection[] };

const anyAccount = () => true;

const repeatLabels = { monthly: "Monthly", yearly: "Yearly" } as const;

/** A Due Date form's fields, as the API takes them; a blank amount, Account or repeat is none. */
function dueDateFields(form: HTMLFormElement) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const days = text("reminderDays");
  return {
    title: data.get("title"),
    date: data.get("date"),
    repeat: text("repeat") || null,
    // NaN for an amount that can't be read, which the contract refuses.
    amountCents: text("amount") === "" ? null : (centsFromText(text("amount")) ?? Number.NaN),
    accountId: text("accountId") || null,
    // NaN for a figure that isn't whole, which the contract refuses.
    reminderDays: /^\d+$/.test(days) ? Number(days) : Number.NaN,
  };
}

/** The fields of a Due Date, empty for a new one. `idPrefix` keeps each form's labels to its own fields. */
function DueDateFields({
  idPrefix,
  dueDate,
  today,
  collections,
}: Collections & { idPrefix: string; dueDate?: DueDate; today: string }) {
  const id = (field: string) => `${idPrefix}-${field}`;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("title")}>Title</Label>
        <Input
          id={id("title")}
          name="title"
          placeholder="e.g. Rent"
          maxLength={DUE_DATE_TITLE_MAX_LENGTH}
          defaultValue={dueDate?.title}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("date")}>Due on</Label>
        <Input id={id("date")} name="date" type="date" defaultValue={dueDate?.date ?? today} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("repeat")}>Repeats</Label>
        <NativeSelect id={id("repeat")} name="repeat" defaultValue={dueDate?.repeat ?? ""}>
          <option value="">Doesn&apos;t repeat</option>
          <option value="monthly">{repeatLabels.monthly}</option>
          <option value="yearly">{repeatLabels.yearly}</option>
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("amount")}>Amount (optional)</Label>
        <Input
          id={id("amount")}
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 1850.00"
          defaultValue={dueDate === undefined || dueDate.amountCents === null ? undefined : textFromCents(dueDate.amountCents)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("account")}>Account (optional)</Label>
        <NativeSelect id={id("account")} name="accountId" defaultValue={dueDate?.account?.id ?? ""}>
          <option value="">No account</option>
          <AccountOptions collections={collections} include={anyAccount} />
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("reminderDays")}>Remind me (days before)</Label>
        <Input
          id={id("reminderDays")}
          name="reminderDays"
          type="number"
          min={0}
          max={DUE_DATE_REMINDER_MAX_DAYS}
          defaultValue={dueDate?.reminderDays ?? DEFAULT_DUE_DATE_REMINDER_DAYS}
        />
      </div>
    </div>
  );
}

/** The user's Due Dates, soonest next first, with a form to add one and every change made in place. */
export function DueDateList({ dueDates, collections, today }: Collections & { dueDates: DueDate[]; today: string }) {
  return (
    <div className="flex flex-col gap-6">
      <NewDueDateForm collections={collections} today={today} />
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">{dueDates.length === 1 ? "1 due date" : `${dueDates.length} due dates`}</h2>
        </CardHeader>
        <CardContent>
          {dueDates.length === 0 ? (
            <EmptyState>No due dates yet.</EmptyState>
          ) : (
            <ul aria-label="Due dates" className="flex flex-col divide-y">
              {dueDates.map((dueDate) => (
                <DueDateRow key={dueDate.id} dueDate={dueDate} collections={collections} today={today} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function NewDueDateForm({ collections, today }: Collections & { today: string }) {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = dueDateCreateSchema.safeParse(dueDateFields(form));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1["due-dates"].$post({ json: parsed.data }))) form.reset();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add a due date</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} aria-label="Add a due date" className="flex flex-col gap-3">
          <DueDateFields idPrefix="new-due-date" collections={collections} today={today} />
          <div>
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

/** How a Due Date falls due, e.g. "Monthly from Jan 31, 2026 · next Oct 31, 2026". */
function schedule(dueDate: DueDate) {
  const first = formatCalendarDate(dueDate.date);
  const when = dueDate.repeat === null ? `Due ${first}` : `${repeatLabels[dueDate.repeat]} from ${first}`;
  if (dueDate.nextDate === null) return `${when} · past`;
  return dueDate.repeat === null ? when : `${when} · next ${formatCalendarDate(dueDate.nextDate)}`;
}

function DueDateRow({ dueDate, collections, today }: Collections & { dueDate: DueDate; today: string }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: dueDate.id };
  const details = [
    schedule(dueDate),
    dueDate.account?.name,
    `reminds ${dueDate.reminderDays === 1 ? "1 day" : `${dueDate.reminderDays} days`} before`,
  ].filter((detail) => detail !== undefined);

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = dueDateUpdateSchema.safeParse(dueDateFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1["due-dates"][":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  return (
    <li id={`due-date-${dueDate.id}`} aria-label={dueDate.title} className="flex flex-col gap-2 py-3">
      {editing ? (
        <form onSubmit={onSave} aria-label={`Edit ${dueDate.title}`} className="flex flex-col gap-3">
          <DueDateFields idPrefix={`due-date-${dueDate.id}`} dueDate={dueDate} collections={collections} today={today} />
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
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex flex-col">
            <span className="font-medium">{dueDate.title}</span>
            <span className="text-sm text-muted-foreground">{details.join(" · ")}</span>
          </div>
          <div className="flex items-center gap-3">
            {dueDate.amountCents !== null && <span className="font-medium tabular-nums">{formatCents(dueDate.amountCents)}</span>}
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <DeleteButton
                confirmation={`Delete ${dueDate.title}? Its reminders still to send are deleted too.`}
                disabled={pending}
                onConfirm={() => run(() => getApiClient().api.v1["due-dates"][":id"].$delete({ param }))}
              />
            </div>
          </div>
        </div>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}
