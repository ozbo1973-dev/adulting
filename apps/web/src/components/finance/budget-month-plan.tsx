"use client";

import type { BudgetMonth, Category } from "@adulting/api";
import {
  CATEGORY_TYPES,
  addMonths,
  formatCents,
  formatMonth,
  planVsActual,
  textFromCents,
  type ComparedLine,
} from "@adulting/shared";
import { budgetMonthCreateSchema, plannedAmountSchema } from "@adulting/validation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmContent } from "@/components/forms/confirm-content";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { CategoryName } from "./archived-mark";
import { dropBaselinesConfirmation } from "./baseline-text";
import { categoryTypeHeadings, differenceText, differenceTone } from "./category-figures";
import { plannedAmountFields } from "./finance-text";
import { budgetMonthHref } from "./month-summary";
import { useApiAction } from "@/components/forms/use-api-action";

/** A month to start once the user confirms it removes the Baselines for `years`. */
type BaselineDrop = { month: string; years: string[] };

/** The years a refused start would remove Baselines for, or undefined when it was refused for something else. */
async function yearsToConfirm(res: Response) {
  if (res.status !== 409) return undefined;
  const body = (await res.json().catch(() => undefined)) as { error?: string; years?: string[] } | undefined;
  return body?.error === "month_drops_baseline" ? body.years : undefined;
}

/**
 * Starts the Budget Month `month` (a copy of the latest one), then shows it, in the Collection viewed if any. A month
 * that removes Baselines is asked about first, in `confirmation`, which the caller renders; it asks again if the
 * years have changed since.
 */
function useStartMonth(collectionId?: string) {
  const { submit, error, setError, pending } = useApiAction();
  const [drop, setDrop] = useState<BaselineDrop>();

  async function start(month: unknown, dropBaselineYears?: string[]) {
    let started: string | undefined;
    let toConfirm: BaselineDrop | undefined;
    const saved = await submit(
      budgetMonthCreateSchema,
      { month, dropBaselineYears },
      async (json) => {
        started = json.month;
        const res = await getApiClient().api.v1["budget-months"].$post({ json });
        const years = await yearsToConfirm(res.clone());
        if (years) toConfirm = { month: json.month, years };
        return res;
      },
      { navigateTo: () => started && budgetMonthHref(started, collectionId), push: true },
    );
    if (toConfirm) {
      // A question, not an error.
      setError(undefined);
      setDrop(toConfirm);
    }
    if (saved) setDrop(undefined);
  }

  function cancel() {
    setDrop(undefined);
    setError(undefined);
  }

  const confirmation = drop && (
    <DropBaselinesDialog
      {...drop}
      error={error}
      pending={pending}
      onConfirm={() => void start(drop.month, drop.years)}
      onCancel={cancel}
    />
  );

  // While it's asking, the confirmation shows the error.
  return { start, error: drop ? undefined : error, pending, confirmation };
}

/** Asks before starting a month that removes Baselines, naming them. */
function DropBaselinesDialog({
  month,
  years,
  error,
  pending,
  onConfirm,
  onCancel,
}: BaselineDrop & { error?: string; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { title, body } = dropBaselinesConfirmation(month, years);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onCancel()}>
      <ConfirmContent title={title} confirmLabel="Remove and add month" destructive error={error} pending={pending} onConfirm={onConfirm}>
        {body}
      </ConfirmContent>
    </Dialog>
  );
}

/** The form for the first Budget Month, which plans for every active Category. */
export function StartFirstMonth({ thisMonth }: { thisMonth: string }) {
  const { start, error, pending, confirmation } = useStartMonth();

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void start(new FormData(event.currentTarget).get("month"));
          }}
          className="flex flex-col gap-2"
        >
          <Label htmlFor="first-month">Start your first month</Label>
          <div className="flex gap-2">
            <Input id="first-month" name="month" type="month" defaultValue={thisMonth} className="sm:w-48" />
            <Button type="submit" disabled={pending}>
              Start month
            </Button>
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </form>
        {confirmation}
      </CardContent>
    </Card>
  );
}

/**
 * A Budget Month's plan by income and expenses against what its Transactions add up to, with every
 * change to the plan made in this month only.
 */
export function BudgetMonthPlan({
  budgetMonth,
  months,
  categories,
  collectionId,
}: {
  budgetMonth: BudgetMonth;
  /** Every started month, "YYYY-MM", oldest first. */
  months: string[];
  /** Every Category in the Budget, planned this month or not. */
  categories: Category[];
  /** The Collection whose actuals are shown; the whole Budget's without one. Kept as the month changes. */
  collectionId?: string;
}) {
  const compared = planVsActual({ categories, plan: budgetMonth.categories, actuals: budgetMonth.actuals });
  const shown = new Set(CATEGORY_TYPES.flatMap((type) => compared[type].lines.map((line) => line.id)));
  // An archived Category can't be added to a plan, so it isn't offered.
  const unplanned = categories.filter((category) => !shown.has(category.id) && !category.archived);

  return (
    <div className="flex flex-col gap-6">
      <MonthNav month={budgetMonth.month} months={months} collectionId={collectionId} />
      <Link
        href={`/finance/transactions?month=${budgetMonth.month}${collectionId ? `&collectionId=${collectionId}` : ""}`}
        className="text-sm underline-offset-4 hover:underline"
      >
        View this month&rsquo;s transactions
      </Link>
      {CATEGORY_TYPES.map((type) => {
        const { lines, plannedCents, actualCents, differenceCents } = compared[type];
        return (
          <Card key={type}>
            <CardHeader className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-lg font-semibold">{categoryTypeHeadings[type]}</h2>
              <dl className="flex flex-wrap gap-x-4 text-sm tabular-nums">
                <div className="flex gap-1">
                  <dt className="text-muted-foreground">Planned</dt>
                  <dd className="font-semibold">{formatCents(plannedCents)}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-muted-foreground">Actual</dt>
                  <dd className="font-semibold">{formatCents(actualCents)}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="sr-only">Difference</dt>
                  <dd className={differenceTone(type, differenceCents)}>{differenceText(type, differenceCents)}</dd>
                </div>
              </dl>
            </CardHeader>
            <CardContent>
              {lines.length === 0 ? (
                <EmptyState>Nothing planned for {type} this month.</EmptyState>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Planned</TableHead>
                      <TableHead className="text-right">Actual</TableHead>
                      <TableHead>Difference</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lines.map((line) => (
                      <ComparedRow key={line.id} month={budgetMonth.month} line={line} />
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        );
      })}
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">Not planned this month</h2>
        </CardHeader>
        <CardContent>
          {unplanned.length === 0 ? (
            <EmptyState>
              Every category is in this month&rsquo;s plan.{" "}
              <Link href="/finance/categories" className="underline-offset-4 hover:underline">
                Manage categories
              </Link>
            </EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unplanned.map((category) => (
                  <UnplannedRow key={category.id} month={budgetMonth.month} category={category} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MonthNav({ month, months, collectionId }: { month: string; months: string[]; collectionId?: string }) {
  const router = useRouter();
  const { start, error, pending, confirmation } = useStartMonth(collectionId);
  const index = months.indexOf(month);
  const previous = months[index - 1];
  const next = months[index + 1];
  const nextToStart = addMonths(months.at(-1) ?? month, 1);

  return (
    <nav className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {previous ? (
            <Link href={budgetMonthHref(previous, collectionId)} className="text-sm underline-offset-4 hover:underline">
              &larr; {formatMonth(previous)}
            </Link>
          ) : null}
          <NativeSelect
            aria-label="Month"
            value={month}
            onChange={(event) => router.push(budgetMonthHref(event.target.value, collectionId))}
            className="w-44"
          >
            {months.map((option) => (
              <option key={option} value={option}>
                {formatMonth(option)}
              </option>
            ))}
          </NativeSelect>
          {next ? (
            <Link href={budgetMonthHref(next, collectionId)} className="text-sm underline-offset-4 hover:underline">
              {formatMonth(next)} &rarr;
            </Link>
          ) : null}
        </div>
        <Button variant="outline" size="sm" disabled={pending} onClick={() => void start(nextToStart)}>
          Start {formatMonth(nextToStart)}
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {confirmation}
    </nav>
  );
}

/** The route for a Category's planned amount in a month. */
function plannedRoute() {
  return getApiClient().api.v1["budget-months"][":month"].categories[":categoryId"];
}

/**
 * A Category's planned amount (editable) against its actual. One with Transactions but no plan this
 * month can be added to the plan.
 */
function ComparedRow({ month, line }: { month: string; line: ComparedLine }) {
  const { run, submit, error, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { month, categoryId: line.id };

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await submit(plannedAmountSchema, plannedAmountFields(event.currentTarget), (json) =>
      plannedRoute().$put({ param, json }),
    );
    if (saved) setEditing(false);
  }

  const name = (
    <TableCell className="font-medium">
      <CategoryName category={line} />
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </TableCell>
  );

  if (editing) {
    return (
      <TableRow>
        {name}
        <TableCell colSpan={4}>
          <form onSubmit={onSave} className="flex items-center justify-end gap-2">
            <Input
              name="amount"
              aria-label={`Planned for ${line.name}`}
              inputMode="decimal"
              defaultValue={textFromCents(line.plannedCents)}
              className="w-32 text-right tabular-nums"
              autoFocus
            />
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </form>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <TableRow>
      {name}
      <TableCell className="text-right tabular-nums">{formatCents(line.plannedCents)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatCents(line.actualCents)}</TableCell>
      <TableCell className={differenceTone(line.type, line.differenceCents)}>
        {line.planned ? differenceText(line.type, line.differenceCents) : "Not in this month’s plan"}
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          {line.planned ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => void run(() => plannedRoute().$delete({ param }))}
              >
                Remove
              </Button>
            </>
          ) : (
            // An archived Category can't be planned in a month that doesn't already plan it.
            !line.archived && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => void run(() => plannedRoute().$put({ param, json: { plannedCents: 0 } }))}
              >
                Add to this month
              </Button>
            )
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

function UnplannedRow({ month, category }: { month: string; category: Category }) {
  const { run, error, pending } = useApiAction();
  const param = { month, categoryId: category.id };

  return (
    <TableRow>
      <TableCell className="font-medium">
        {category.name}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
      <TableCell className="text-muted-foreground">{categoryTypeHeadings[category.type]}</TableCell>
      <TableCell>
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void run(() => plannedRoute().$put({ param, json: { plannedCents: 0 } }))}
          >
            Add to this month
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
