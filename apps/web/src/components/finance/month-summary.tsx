"use client";

import { formatCalendarDate, formatCents, type MonthlySummary } from "@adulting/shared";
import Link from "next/link";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { BaselineMark, BaselineNote } from "./baseline-mark";
import { withCollection } from "./collection-href";

/** A Budget Month's page, for the whole Budget or, given `collectionId`, one Collection. */
export function budgetMonthHref(month: string, collectionId?: string) {
  return withCollection(`/finance/budget/${month}`, collectionId);
}

/** An amount that may not be known yet: without a starting balance there is no ending balance either. */
function known(cents: number | null) {
  return cents === null ? "—" : formatCents(cents);
}

function Figure({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className={cn(strong ? "font-medium" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold", tone)}>{value}</dd>
    </div>
  );
}

/**
 * The month's starting balance across the cash Accounts in view, what came in and went out, and the
 * ending balance that leaves. Accounts with no snapshot yet are named, with a prompt to add one.
 */
export function MonthSummary({ month, summary }: { month: string; summary: MonthlySummary }) {
  const first = formatCalendarDate(`${month}-01`);
  const missing = summary.accounts.filter((account) => account.startingCents === null);
  const fromBaseline = summary.accounts.filter((account) => account.startingBaseline);
  const saved = summary.savingsCents >= 0;

  return (
    <section aria-labelledby="month-summary">
      <Card>
        <CardHeader>
          <h2 id="month-summary" className="text-lg font-semibold">
            Summary
          </h2>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="flex flex-col divide-y text-sm">
            <Figure label={`Starting balance (${first})`} value={known(summary.startingCents)} strong />
            <Figure label="Income" value={formatCents(summary.incomeCents)} />
            <Figure label="Expenses" value={formatCents(summary.expenseCents)} />
            <Figure label="Transfers in" value={formatCents(summary.transfersInCents)} />
            <Figure label="Transfers out" value={formatCents(summary.transfersOutCents)} />
            <Figure label="Net transfers" value={formatCents(summary.netTransfersCents)} />
            <Figure label="Ending balance" value={known(summary.endingCents)} strong />
            <Figure
              label={saved ? "Saved this month" : "Spent more than earned"}
              value={formatCents(Math.abs(summary.savingsCents))}
              tone={saved ? undefined : "text-destructive"}
            />
          </dl>
          <p className="text-xs text-muted-foreground">
            The starting balance comes from each cash account&rsquo;s balance snapshot on or before {first}, or from last
            month&rsquo;s ending balance when that snapshot is older.
          </p>
          {fromBaseline.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <BaselineMark />
                The starting balance carries forward the Dec 31 Baseline balance of{" "}
                {fromBaseline.map((account) => account.name).join(", ")}.
              </p>
              <BaselineNote />
            </div>
          )}
          {summary.accounts.length === 0 ? (
            <p className="text-sm">
              There are no checking, savings or cash accounts here yet.{" "}
              <Link href="/finance/accounts" className="underline underline-offset-4">
                Add an account
              </Link>
            </p>
          ) : (
            missing.length > 0 && (
              <div className="flex flex-col gap-1 rounded-md bg-muted/50 p-3 text-sm">
                <p>
                  {missing.length === summary.accounts.length
                    ? "Add a balance snapshot to see this month's starting and ending balances."
                    : `These accounts have no balance on or before ${first}, so they aren't in the starting balance:`}
                </p>
                <ul className="flex flex-col gap-1">
                  {missing.map((account) => (
                    <li key={account.id}>
                      <Link href={`/finance/accounts/${account.id}`} className="underline underline-offset-4">
                        Add a snapshot for {account.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}
        </CardContent>
      </Card>
    </section>
  );
}
