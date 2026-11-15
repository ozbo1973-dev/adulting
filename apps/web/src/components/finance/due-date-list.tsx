"use client";

import type { Category, Collection, DueDate, DueDateOnDate } from "@adulting/api";
import {
  DEFAULT_DUE_DATE_REMINDER_DAYS,
  DUE_DATE_REMINDER_MAX_DAYS,
  formatCalendarDate,
  formatCents,
  textFromCents,
} from "@adulting/shared";
import { DUE_DATE_TITLE_MAX_LENGTH, dueDateCreateSchema, dueDateUpdateSchema } from "@adulting/validation";
import { Fragment } from "react";
import { FormDialog } from "@/components/forms/form-dialog";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DueStatusBadge } from "@/components/due-status/due-status-badge";
import { getApiClient } from "@/lib/api-client";
import { formFields } from "@/lib/form-fields";
import { DeleteButton } from "@/components/forms/delete-button";
import { usePaidDateOffer } from "./due-date-transaction";
import { CategoryName } from "./archived-mark";
import { AccountOptions } from "./transaction-list";
import { useApiAction } from "@/components/forms/use-api-action";

/** The Accounts a Due Date can be for, and the active expense Categories it can be given. */
type Collections = { collections: Collection[]; categories: Category[] };

const anyAccount = () => true;

const repeatLabels = { monthly: "Monthly", yearly: "Yearly" } as const;

/** A Due Date form's fields, as the API takes them; a blank amount, Account, Category or repeat is none. */
function dueDateFields(form: HTMLFormElement) {
  const { text, optionalText, cents, whole } = formFields(form);
  return {
    title: text("title"),
    date: text("date"),
    repeat: optionalText("repeat"),
    amountCents: cents("amount"),
    accountId: optionalText("accountId"),
    categoryId: optionalText("categoryId"),
    reminderDays: whole("reminderDays"),
    autopay: text("autopay") === "on",
  };
}

/** The fields of a Due Date, empty for a new one. `idPrefix` keeps each form's labels to its own fields. */
function DueDateFields({
  idPrefix,
  dueDate,
  today,
  collections,
  categories,
}: Collections & { idPrefix: string; dueDate?: DueDate; today: string }) {
  const id = (field: string) => `${idPrefix}-${field}`;
  // An archived Category takes no new Due Dates, but one already set stays offered, marked, so saving keeps it.
  const kept = dueDate?.category?.archived ? dueDate.category : undefined;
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
        <Label htmlFor={id("category")}>Category (optional)</Label>
        <NativeSelect id={id("category")} name="categoryId" defaultValue={dueDate?.category?.id ?? ""}>
          <option value="">No category</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
          {kept && <option value={kept.id}>{kept.name} (archived)</option>}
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
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="autopay" defaultChecked={dueDate?.autopay ?? false} className="size-4 accent-primary" />
        Autopay (paid automatically, so it&apos;s never overdue)
      </label>
    </div>
  );
}

/** The active Categories a paid date's Transaction can be recorded under, income or expense. */
type TransactionCategories = { transactionCategories: Category[] };

/**
 * The user's Due Dates, soonest next first, with a button to add one, each row's edit and delete, and each paid
 * date's Transaction to record.
 */
export function DueDateList({
  dueDates,
  collections,
  categories,
  transactionCategories,
  today,
}: Collections & TransactionCategories & { dueDates: DueDate[]; today: string }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <NewDueDateDialog collections={collections} categories={categories} today={today} />
      </div>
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
                <DueDateRow
                  key={dueDate.id}
                  dueDate={dueDate}
                  collections={collections}
                  categories={categories}
                  transactionCategories={transactionCategories}
                  today={today}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function NewDueDateDialog({ collections, categories, today }: Collections & { today: string }) {
  return (
    <FormDialog
      title="Add a due date"
      submitLabel="Add"
      trigger={<Button>Add a due date</Button>}
      save={(form, submit) =>
        submit(dueDateCreateSchema, dueDateFields(form), (json) => getApiClient().api.v1["due-dates"].$post({ json }))
      }
    >
      <DueDateFields idPrefix="new-due-date" collections={collections} categories={categories} today={today} />
    </FormDialog>
  );
}

/**
 * How a Due Date falls due, e.g. "Monthly from Jan 31, 2026 · next Oct 31, 2026". A passed one-time Due Date reads
 * "· past", unless it's Overdue: its badge says so instead.
 */
function schedule(dueDate: DueDate) {
  const first = formatCalendarDate(dueDate.date);
  const when = dueDate.repeat === null ? `Due ${first}` : `${repeatLabels[dueDate.repeat]} from ${first}`;
  if (dueDate.nextDate === null) return dueDate.status === "overdue" ? when : `${when} · past`;
  return dueDate.repeat === null ? when : `${when} · next ${formatCalendarDate(dueDate.nextDate)}`;
}

function DueDateRow({
  dueDate,
  collections,
  categories,
  transactionCategories,
  today,
}: Collections & TransactionCategories & { dueDate: DueDate; today: string }) {
  const { run, error, pending } = useApiAction();
  const param = { id: dueDate.id };
  const details = [
    schedule(dueDate),
    dueDate.account?.name,
    dueDate.category && <CategoryName category={dueDate.category} />,
    dueDate.autopay ? "Autopay" : undefined,
    `reminds ${dueDate.reminderDays === 1 ? "1 day" : `${dueDate.reminderDays} days`} before`,
  ].filter((detail) => detail !== undefined && detail !== null);

  return (
    <li id={`due-date-${dueDate.id}`} aria-label={dueDate.title} className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-col">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {dueDate.title}
            {dueDate.status !== null && <DueStatusBadge status={dueDate.status} />}
          </span>
          <span className="text-sm text-muted-foreground">
            {details.map((detail, index) => (
              <Fragment key={index}>
                {index > 0 && " · "}
                {detail}
              </Fragment>
            ))}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {dueDate.amountCents !== null && <span className="font-medium tabular-nums">{formatCents(dueDate.amountCents)}</span>}
          <div className="flex gap-1">
            <FormDialog
              title={`Edit ${dueDate.title}`}
              trigger={
                <Button variant="ghost" size="sm">
                  Edit
                </Button>
              }
              save={(form, submit) =>
                submit(dueDateUpdateSchema, dueDateFields(form), (json) =>
                  getApiClient().api.v1["due-dates"][":id"].$patch({ param, json }),
                )
              }
            >
              <DueDateFields
                idPrefix={`due-date-${dueDate.id}`}
                dueDate={dueDate}
                collections={collections}
                categories={categories}
                today={today}
              />
            </FormDialog>
            <DeleteButton
              confirmation={`Delete ${dueDate.title}? Its reminders still to send are deleted too.`}
              disabled={pending}
              onConfirm={() => run(() => getApiClient().api.v1["due-dates"][":id"].$delete({ param }))}
            />
          </div>
        </div>
      </div>
      {dueDate.dates.length > 0 && (
        // Each date beside its own button, so it's plain which date each marks; the row's one badge is its status.
        <ul aria-label={`${dueDate.title} dates`} className="flex flex-col gap-1">
          {dueDate.dates.map((onDate) => (
            <DueDateDate
              key={onDate.date}
              dueDate={dueDate}
              onDate={onDate}
              today={today}
              collections={collections}
              categories={transactionCategories}
            />
          ))}
        </ul>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

/** One date of a Due Date, with its controls, and the Transaction it offers once marked paid. */
function DueDateDate({
  dueDate,
  onDate,
  today,
  collections,
  categories,
}: Collections & { dueDate: DueDate; onDate: DueDateOnDate; today: string }) {
  const { date, status } = onDate;
  const { actions, offer } = usePaidDateOffer({
    idPrefix: `due-date-${dueDate.id}-${date}-transaction`,
    dueDateId: dueDate.id,
    title: dueDate.title,
    paidDate: onDate,
    today,
    collections,
    categories,
  });
  return (
    <li className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className={status === "overdue" ? "text-destructive" : "text-muted-foreground"}>
          {date < today ? "Was due" : "Due"} {formatCalendarDate(date)}
        </span>
        {actions}
      </div>
      {offer}
    </li>
  );
}
