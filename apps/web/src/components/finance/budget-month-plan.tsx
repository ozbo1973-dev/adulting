"use client";

import type { BudgetMonth, Category } from "@adulting/api";
import {
  CATEGORY_TYPES,
  addMonths,
  centsFromText,
  formatCents,
  formatMonth,
  planVsActual,
  textFromCents,
  type CategoryType,
  type ComparedLine,
} from "@adulting/shared";
import { budgetMonthCreateSchema, plannedAmountSchema } from "@adulting/validation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { categoryTypeHeadings } from "./category-list";
import { budgetMonthHref } from "./month-summary";
import { useApiAction } from "./use-api-action";

/** Starts the Budget Month `month` (a copy of the latest one), then shows it, in the Collection viewed if any. */
function useStartMonth(collectionId?: string) {
  const router = useRouter();
  const action = useApiAction();

  async function start(month: unknown) {
    const parsed = budgetMonthCreateSchema.safeParse({ month });
    if (!parsed.success) {
      action.setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await action.run(() => getApiClient().api.v1["budget-months"].$post({ json: parsed.data }))) {
      router.push(budgetMonthHref(parsed.data.month, collectionId));
    }
  }

  return { ...action, start };
}

/** The form for the first Budget Month, which plans for every Category. */
export function StartFirstMonth({ thisMonth }: { thisMonth: string }) {
  const { start, error, pending } = useStartMonth();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void start(new FormData(event.currentTarget).get("month"));
      }}
      className="flex flex-col gap-2 rounded-lg border border-dashed p-4"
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
  );
}

/** How far actual is from planned, in words: more income or spending than planned, or less. */
function differenceText(type: CategoryType, differenceCents: number) {
  if (differenceCents === 0) return "On plan";
  const amount = formatCents(Math.abs(differenceCents));
  if (type === "income") return differenceCents > 0 ? `${amount} more` : `${amount} short`;
  return differenceCents > 0 ? `${amount} over` : `${amount} under`;
}

/** Bad news (less income, or more spending, than planned) stands out. */
function differenceTone(type: CategoryType, differenceCents: number) {
  const worse = type === "income" ? differenceCents < 0 : differenceCents > 0;
  return worse ? "text-destructive" : "text-muted-foreground";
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
  const unplanned = categories.filter((category) => !shown.has(category.id));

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
          <section key={type} className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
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
            </header>
            {lines.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing planned for {type} this month.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {lines.map((line) => (
                  <ComparedRow key={line.id} month={budgetMonth.month} line={line} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Not planned this month</h2>
        {unplanned.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every category is in this month&rsquo;s plan.{" "}
            <Link href="/finance/categories" className="underline-offset-4 hover:underline">
              Manage categories
            </Link>
          </p>
        ) : (
          <ul className="flex flex-col divide-y">
            {unplanned.map((category) => (
              <UnplannedRow key={category.id} month={budgetMonth.month} category={category} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MonthNav({ month, months, collectionId }: { month: string; months: string[]; collectionId?: string }) {
  const router = useRouter();
  const { start, error, pending } = useStartMonth(collectionId);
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
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { month, categoryId: line.id };

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = String(new FormData(event.currentTarget).get("amount") ?? "");
    const parsed = plannedAmountSchema.safeParse({ plannedCents: centsFromText(amount) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => plannedRoute().$put({ param, json: parsed.data }))) setEditing(false);
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      {editing ? (
        <form onSubmit={onSave} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <span className="flex-1 font-medium">{line.name}</span>
          <Input
            name="amount"
            aria-label={`Planned for ${line.name}`}
            inputMode="decimal"
            defaultValue={textFromCents(line.plannedCents)}
            className="sm:w-36"
            autoFocus
          />
          <Button type="submit" size="sm" disabled={pending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col">
            <span className="font-medium">{line.name}</span>
            <span className={cn("text-sm", differenceTone(line.type, line.differenceCents))}>
              {line.planned ? differenceText(line.type, line.differenceCents) : "Not in this month’s plan"}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <dl className="flex gap-4 text-sm tabular-nums">
              <div className="flex flex-col items-end">
                <dt className="text-muted-foreground">Planned</dt>
                <dd>{formatCents(line.plannedCents)}</dd>
              </div>
              <div className="flex flex-col items-end">
                <dt className="text-muted-foreground">Actual</dt>
                <dd>{formatCents(line.actualCents)}</dd>
              </div>
            </dl>
            <div className="flex gap-1">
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
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => void run(() => plannedRoute().$put({ param, json: { plannedCents: 0 } }))}
                >
                  Add to this month
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

function UnplannedRow({ month, category }: { month: string; category: Category }) {
  const { run, error, pending } = useApiAction();
  const param = { month, categoryId: category.id };

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="font-medium">{category.name}</span>
          <span className="text-sm text-muted-foreground">{categoryTypeHeadings[category.type]}</span>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => void run(() => plannedRoute().$put({ param, json: { plannedCents: 0 } }))}
        >
          Add to this month
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}
