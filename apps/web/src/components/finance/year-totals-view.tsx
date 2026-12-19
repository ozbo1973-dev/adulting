import {
  BASELINE_NOTE,
  CATEGORY_TYPES,
  accountKind,
  accountTypeLabel,
  formatCalendarDate,
  formatCents,
  formatMonth,
  type BudgetYearTotals,
  type ComparedLine,
  type NetWorthLine,
  type YearCashFlow,
  type YearComparison,
  type YearTotals,
} from "@adulting/shared";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { CategoryName } from "./archived-mark";
import { BaselineMark, BaselineNote } from "./baseline-mark";
import { categoryTypeHeadings, differenceText, differenceTone } from "./category-figures";
import { Change } from "./net-worth-view";

/** A year with Budget Months, "YYYY", and its label (`yearLabel`), or a Baseline's, "2024 (Baseline)". */
export type YearOption = { year: string; label: string; baseline: boolean };

/** The Year Totals page for `year`, "YYYY". */
function yearTotalsHref(year: string) {
  return `/finance/year-totals?year=${year}`;
}

function Figure({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className={cn(strong ? "font-medium" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold", tone)}>{value}</dd>
    </div>
  );
}

/** Every year, the Baselines' then the Budget's, by its label; the one in view isn't a link. */
function YearNav({ year, years }: { year: string; years: YearOption[] }) {
  return (
    <nav aria-label="Year" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {years.map((each) => {
        // A Baseline's year carries the Baseline mark's note.
        const title = each.baseline ? BASELINE_NOTE : undefined;
        return each.year === year ? (
          <span key={each.year} aria-current="page" title={title} className="font-semibold">
            {each.label}
          </span>
        ) : (
          <Link
            key={each.year}
            href={yearTotalsHref(each.year)}
            title={title}
            className={cn("underline-offset-4 hover:underline", each.baseline && "text-muted-foreground")}
          >
            {each.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A column heading for a year's figures, marked when they're a Baseline's. */
function YearHeading({ label, baseline }: { label: string; baseline: boolean }) {
  return (
    <span className="flex flex-col items-end gap-0.5 py-1">
      {label}
      {baseline && <BaselineMark />}
    </span>
  );
}

/**
 * The year's cash flow beside the previous year's Baseline, entered by the user; budget-wide, as a Baseline is. A
 * Baseline year's own figures are marked too.
 */
function ComparedCashFlow({
  label,
  baseline,
  cashFlow,
  comparison,
}: {
  label: string;
  baseline: boolean;
  cashFlow: YearCashFlow;
  comparison: YearComparison;
}) {
  const rows: [string, (each: YearCashFlow) => string][] = [
    ["Income", (each) => formatCents(each.incomeCents)],
    ["Expenses", (each) => formatCents(each.expenseCents)],
    // Signed, as either column may have spent more than it earned.
    ["Saved", (each) => formatCents(each.savingsCents)],
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow className="align-bottom">
          <TableHead scope="col">
            <span className="sr-only">Figure</span>
          </TableHead>
          <TableHead scope="col" className="text-right">
            <YearHeading label={label} baseline={baseline} />
          </TableHead>
          <TableHead scope="col" className="text-right">
            <YearHeading label={comparison.label} baseline />
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(([name, figure]) => (
          <TableRow key={name}>
            <TableHead scope="row" className="font-normal text-muted-foreground">
              {name}
            </TableHead>
            <TableCell className="text-right tabular-nums">{figure(cashFlow)}</TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">{figure(comparison.cashFlow)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function CategoryRow({ line }: { line: ComparedLine }) {
  return (
    <TableRow>
      <TableCell className="font-medium">
        <CategoryName category={line} />
      </TableCell>
      <TableCell className="text-right tabular-nums">{formatCents(line.plannedCents)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatCents(line.actualCents)}</TableCell>
      <TableCell className={differenceTone(line.type, line.differenceCents)}>
        {line.planned ? differenceText(line.type, line.differenceCents) : "Not planned this year"}
      </TableCell>
    </TableRow>
  );
}

function AddSnapshot({ line }: { line: NetWorthLine }) {
  return (
    <Link href={`/finance/accounts/${line.id}`} className="text-sm underline underline-offset-4">
      Add a snapshot for {line.name}
    </Link>
  );
}

/** An Account's balance at the year's end and, when the year is `compared`, its change. */
function AccountRow({ year, line, compared }: { year: string; line: NetWorthLine; compared: boolean }) {
  return (
    <TableRow>
      <TableCell>
        <Link href={`/finance/accounts/${line.id}`} className="font-medium underline-offset-4 hover:underline">
          {line.name}
        </Link>
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {accountTypeLabel(line.type)}
          {line.date && ` · as of ${formatCalendarDate(line.date)}`}
          {line.baseline && <BaselineMark />}
        </span>
      </TableCell>
      {!compared ? (
        <TableCell className="text-right tabular-nums">
          {line.balanceCents === null ? <AddSnapshot line={line} /> : formatCents(line.balanceCents)}
        </TableCell>
      ) : line.balanceCents === null || line.changeCents === null || line.sinceDate === null ? (
        <TableCell colSpan={2} className="text-right">
          <AddSnapshot line={line} />
        </TableCell>
      ) : (
        <>
          <TableCell className="text-right tabular-nums">{formatCents(line.balanceCents)}</TableCell>
          <TableCell className="text-right">
            <span className="flex flex-col items-end">
              <Change kind={accountKind(line.type)} changeCents={line.changeCents} />
              <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                {line.sinceDate.startsWith(year)
                  ? `from its first snapshot, ${formatCalendarDate(line.sinceDate)}`
                  : `since ${formatCalendarDate(line.sinceDate)}`}
                {line.sinceBaseline && <BaselineMark />}
              </span>
            </span>
          </TableCell>
        </>
      )}
    </TableRow>
  );
}

/**
 * A Budget year's cash flow by Category, each one's actual against its plan summed over the year, and where its
 * figures come from.
 */
function BudgetCashFlowDetail({ totals }: { totals: BudgetYearTotals }) {
  const { months, comparison } = totals;
  // A year in view has at least one Budget Month.
  const [first, last] = [formatMonth(months[0]!), formatMonth(months.at(-1)!)];
  const covered = first === last ? first : `${first} to ${last}`;
  return (
    <>
      {CATEGORY_TYPES.map((type) => {
        const { lines, plannedCents, actualCents, differenceCents } = totals.categories[type];
        return (
          <section key={type} aria-labelledby={`year-${type}`} className="flex flex-col gap-1">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 id={`year-${type}`} className="font-semibold">
                {categoryTypeHeadings[type]} by category
              </h3>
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
              <EmptyState>Nothing planned or recorded for {type} this year.</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Planned</TableHead>
                    <TableHead className="text-right">Actual</TableHead>
                    <TableHead>Difference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line) => (
                    <CategoryRow key={line.id} line={line} />
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        );
      })}
      <p className="text-xs text-muted-foreground">
        From your transactions dated in {covered}, the months your budget covers this year; planned amounts are summed
        over its budget months. Transfers and account balances aren&rsquo;t part of cash flow.
        {comparison && ` The ${comparison.label} Baseline's income and expenses are one total each for your whole budget.`}
      </p>
    </>
  );
}

/**
 * One year's totals in two sections that are never combined: cash flow, from Transactions (income,
 * expenses, savings, and each Category's actual against its plan summed over the year) or, for a Baseline's
 * year, as entered, and balance movements, from Balance Snapshots (by Account, by type and as net worth).
 */
export function YearTotalsView({ totals, years }: { totals: YearTotals; years: YearOption[] }) {
  const { cashFlow, comparison, balances } = totals;
  const fromBaseline = balances.accounts.some((line) => line.baseline || line.sinceBaseline);
  // Only the oldest Baseline is compared with nothing; a Budget year without a Baseline still has its changes.
  const compared = balances.change !== null;
  const saved = cashFlow.savingsCents >= 0;
  const yearEnd = formatCalendarDate(`${totals.year}-12-31`);

  return (
    <div className="flex flex-col gap-6">
      <YearNav year={totals.year} years={years} />
      {totals.kind === "baseline" && !comparison && (
        <p className="text-sm text-muted-foreground">
          {totals.year} is your oldest Baseline, so there&rsquo;s nothing to compare it with.
        </p>
      )}
      <section aria-labelledby="year-cash-flow">
        <Card>
          <CardHeader>
            <h2 id="year-cash-flow" className="text-lg font-semibold">
              Cash flow
            </h2>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {comparison ? (
              <ComparedCashFlow
                label={totals.label}
                baseline={totals.kind === "baseline"}
                cashFlow={cashFlow}
                comparison={comparison}
              />
            ) : (
              <dl className="flex flex-col divide-y text-sm">
                <Figure label="Income" value={formatCents(cashFlow.incomeCents)} />
                <Figure label="Expenses" value={formatCents(cashFlow.expenseCents)} />
                <Figure
                  label={saved ? "Saved" : "Spent more than earned"}
                  value={formatCents(Math.abs(cashFlow.savingsCents))}
                  strong
                  tone={saved ? undefined : "text-destructive"}
                />
              </dl>
            )}
            {totals.kind === "budget" ? (
              <BudgetCashFlowDetail totals={totals} />
            ) : (
              <p className="text-xs text-muted-foreground">
                Income and expenses you entered for {totals.year}: one total each for your whole budget.
              </p>
            )}
            {(comparison || totals.kind === "baseline") && <BaselineNote />}
          </CardContent>
        </Card>
      </section>
      <section aria-labelledby="year-balance-movements">
        <Card>
          <CardHeader>
            <h2 id="year-balance-movements" className="text-lg font-semibold">
              Balance movements
            </h2>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="flex flex-col divide-y text-sm">
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="font-medium">Assets</dt>
                <dd className="flex flex-col items-end">
                  <span className="font-semibold tabular-nums">{formatCents(balances.assetsCents)}</span>
                  {balances.change && <Change kind="asset" changeCents={balances.change.assetsCents} />}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="font-medium">Debt</dt>
                <dd className="flex flex-col items-end">
                  <span className="font-semibold tabular-nums">{formatCents(balances.debtCents)}</span>
                  {balances.change && <Change kind="liability" changeCents={balances.change.debtCents} />}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="font-medium">Estimated net worth</dt>
                <dd className="flex flex-col items-end">
                  <span className="font-semibold tabular-nums">{formatCents(balances.netWorthCents)}</span>
                  {balances.change && <Change kind="asset" changeCents={balances.change.netWorthCents} />}
                </dd>
              </div>
            </dl>
            {balances.accounts.length === 0 ? (
              <EmptyState>
                There are no accounts yet.{" "}
                <Link href="/finance/accounts" className="underline underline-offset-4">
                  Add an account
                </Link>
              </EmptyState>
            ) : (
              <>
                <section aria-labelledby="year-by-type" className="flex flex-col gap-1">
                  <h3 id="year-by-type" className="font-semibold">
                    By type
                  </h3>
                  <dl className="flex flex-col divide-y text-sm">
                    {balances.types.map((each) => (
                      <div key={each.type} className="flex items-baseline justify-between gap-4 py-2">
                        <dt>{accountTypeLabel(each.type)}</dt>
                        <dd className="flex flex-col items-end">
                          <span className="tabular-nums">{formatCents(each.balanceCents)}</span>
                          {!compared ? null : each.changeCents === null ? (
                            <span className="text-xs text-muted-foreground">No snapshot yet</span>
                          ) : (
                            <Change kind={accountKind(each.type)} changeCents={each.changeCents} />
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
                <section aria-labelledby="year-by-account" className="flex flex-col gap-1">
                  <h3 id="year-by-account" className="font-semibold">
                    By account
                  </h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Account</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right">Balance</TableHead>
                        {compared && <TableHead className="text-right">Change</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {balances.accounts.map((line) => (
                        <AccountRow key={line.id} year={totals.year} line={line} compared={compared} />
                      ))}
                    </TableBody>
                  </Table>
                </section>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              From the balances you enter for each account, not from transactions. Each balance is the account&rsquo;s
              latest snapshot on or before {yearEnd}
              {compared
                ? `; its change is from its last snapshot before ${totals.year} or, with none, from its first snapshot in ${totals.year}.`
                : "."}
            </p>
            {fromBaseline && <BaselineNote />}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
