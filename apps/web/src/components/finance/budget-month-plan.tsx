"use client";

import type { BudgetMonth, Category, PlannedCategory } from "@adulting/api";
import { CATEGORY_TYPES, addMonths, centsFromText, formatCents, formatMonth, textFromCents } from "@adulting/shared";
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
import { categoryTypeHeadings } from "./category-list";
import { useApiAction } from "./use-api-action";

/** Starts the Budget Month `month` (a copy of the latest one), then shows it. */
function useStartMonth() {
  const router = useRouter();
  const action = useApiAction();

  async function start(month: unknown) {
    const parsed = budgetMonthCreateSchema.safeParse({ month });
    if (!parsed.success) {
      action.setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await action.run(() => getApiClient().api.v1["budget-months"].$post({ json: parsed.data }))) {
      router.push(`/finance/budget/${parsed.data.month}`);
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

/** A Budget Month's plan by income and expenses, with every change to it made in this month only. */
export function BudgetMonthPlan({
  budgetMonth,
  months,
  categories,
}: {
  budgetMonth: BudgetMonth;
  /** Every started month, "YYYY-MM", oldest first. */
  months: string[];
  /** Every Category in the Budget, planned this month or not. */
  categories: Category[];
}) {
  const planned = new Set(budgetMonth.categories.map((category) => category.id));
  const unplanned = categories.filter((category) => !planned.has(category.id));

  return (
    <div className="flex flex-col gap-6">
      <MonthNav month={budgetMonth.month} months={months} />
      {CATEGORY_TYPES.map((type) => {
        const ofType = budgetMonth.categories.filter((category) => category.type === type);
        const total = ofType.reduce((sum, category) => sum + category.plannedCents, 0);
        return (
          <section key={type} className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
            <header className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold">{categoryTypeHeadings[type]}</h2>
              <span className="font-semibold tabular-nums">{formatCents(total)}</span>
            </header>
            {ofType.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing planned for {type} this month.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {ofType.map((category) => (
                  <PlannedRow key={category.id} month={budgetMonth.month} category={category} />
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

function MonthNav({ month, months }: { month: string; months: string[] }) {
  const router = useRouter();
  const { start, error, pending } = useStartMonth();
  const index = months.indexOf(month);
  const previous = months[index - 1];
  const next = months[index + 1];
  const nextToStart = addMonths(months.at(-1) ?? month, 1);

  return (
    <nav className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {previous ? (
            <Link href={`/finance/budget/${previous}`} className="text-sm underline-offset-4 hover:underline">
              &larr; {formatMonth(previous)}
            </Link>
          ) : null}
          <NativeSelect
            aria-label="Month"
            value={month}
            onChange={(event) => router.push(`/finance/budget/${event.target.value}`)}
            className="w-44"
          >
            {months.map((option) => (
              <option key={option} value={option}>
                {formatMonth(option)}
              </option>
            ))}
          </NativeSelect>
          {next ? (
            <Link href={`/finance/budget/${next}`} className="text-sm underline-offset-4 hover:underline">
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

function PlannedRow({ month, category }: { month: string; category: PlannedCategory }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { month, categoryId: category.id };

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
          <span className="flex-1 font-medium">{category.name}</span>
          <Input
            name="amount"
            aria-label={`Planned for ${category.name}`}
            inputMode="decimal"
            defaultValue={textFromCents(category.plannedCents)}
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
        <div className="flex items-center justify-between gap-4">
          <span className="font-medium">{category.name}</span>
          <div className="flex items-center gap-3">
            <span className="tabular-nums">{formatCents(category.plannedCents)}</span>
            <div className="flex gap-1">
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
