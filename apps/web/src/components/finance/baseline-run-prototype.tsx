"use client";

// PROTOTYPE: three ways to enter and manage a run of up to 3 Baselines (wayfinder ticket
// "How a user enters and manages several Baselines"). State is in memory only; nothing saves.
// Rules shown: years are consecutive, the newest is the year before the first Budget Month,
// every year is a full calendar year, only the oldest can be removed, a blank balance carries
// forward from an older year.
import type { Account, Baseline } from "@adulting/api";
import { accountKind, accountTypeLabel, textFromCents } from "@adulting/shared";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BaselineMark } from "@/components/finance/baseline-mark";
import { PrototypeSwitcher } from "@/components/prototype-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MAX_YEARS = 3;

type Year = { income: string; expenses: string; balances: Record<string, string> };
type Run = Record<number, Year>; // keyed by calendar year

type Props = {
  accounts: Account[];
  baseline?: Baseline;
  /** The year before the first Budget Month (or before this year, with none). */
  newestYear: number;
  budgeting: boolean;
};

const blank = (): Year => ({ income: "", expenses: "", balances: {} });

function useRun({ baseline, newestYear }: Props) {
  const [run, setRun] = useState<Run>(() =>
    baseline
      ? {
          [newestYear]: {
            income: textFromCents(baseline.incomeCents),
            expenses: textFromCents(baseline.expenseCents),
            balances: Object.fromEntries(baseline.balances.map((b) => [b.accountId, textFromCents(b.amountCents)])),
          },
        }
      : {},
  );
  const years = Object.keys(run)
    .map(Number)
    .sort((a, b) => a - b); // oldest first
  const oldest = years[0];
  const nextOlder = years.length === 0 ? newestYear : oldest! - 1;
  const canAdd = years.length < MAX_YEARS;

  return {
    run,
    years,
    oldest,
    nextOlder,
    canAdd,
    add: () => setRun((r) => ({ ...r, [nextOlder]: blank() })),
    /** Only the oldest can go; removing the last one removes the Baseline altogether. */
    removeOldest: () =>
      setRun((r) => {
        const next = { ...r };
        delete next[oldest!];
        return next;
      }),
    removeAll: () => setRun({}),
    set: (year: number, patch: Partial<Year>) => setRun((r) => ({ ...r, [year]: { ...r[year]!, ...patch } })),
    setBalance: (year: number, accountId: string, value: string) =>
      setRun((r) => ({ ...r, [year]: { ...r[year]!, balances: { ...r[year]!.balances, [accountId]: value } } })),
    /** What a blank balance shows: the nearest older year's figure, which carries forward. */
    carried: (year: number, accountId: string) => {
      for (const y of years.filter((y) => y < year).reverse()) {
        const value = run[y]!.balances[accountId];
        if (value) return `${value} (from ${y})`;
      }
      return "No balance";
    },
  };
}

type RunApi = ReturnType<typeof useRun>;

function AccountLabel({ account, htmlFor }: { account: Account; htmlFor?: string }) {
  return (
    <div className="flex flex-col">
      <Label htmlFor={htmlFor}>{account.name}</Label>
      <span className="text-xs text-muted-foreground">
        {accountTypeLabel(account.type)}
        {accountKind(account.type) === "liability" && " · amount owed"}
      </span>
    </div>
  );
}

function YearFields({ api, year, accounts }: { api: RunApi; year: number; accounts: Account[] }) {
  const figures = api.run[year]!;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <Label>Income for {year}</Label>
          <Input value={figures.income} onChange={(e) => api.set(year, { income: e.target.value })} inputMode="decimal" />
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <Label>Expenses for {year}</Label>
          <Input
            value={figures.expenses}
            onChange={(e) => api.set(year, { expenses: e.target.value })}
            inputMode="decimal"
          />
        </div>
      </div>
      <h3 className="text-sm font-semibold">Balances on Dec 31, {year}</h3>
      <ul className="flex flex-col divide-y">
        {accounts.map((account) => (
          <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <AccountLabel account={account} htmlFor={`b-${year}-${account.id}`} />
            <Input
              id={`b-${year}-${account.id}`}
              value={figures.balances[account.id] ?? ""}
              placeholder={api.carried(year, account.id)}
              onChange={(e) => api.setBalance(year, account.id, e.target.value)}
              inputMode="decimal"
              className="sm:w-52"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function AddOlder({ api, budgeting }: { api: RunApi; budgeting: boolean }) {
  if (!api.canAdd) return <p className="text-xs text-muted-foreground">You can enter up to {MAX_YEARS} years.</p>;
  return (
    <Button type="button" variant="outline" onClick={api.add}>
      {api.years.length === 0 ? `Add a Baseline for ${api.nextOlder}` : `Add ${api.nextOlder}`}
      {api.years.length === 0 && !budgeting && " (the year before this one)"}
    </Button>
  );
}

/** A: one page, a section per year, newest first, saved together. */
function Stacked({ api, accounts, budgeting }: { api: RunApi; accounts: Account[]; budgeting: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      {[...api.years].reverse().map((year) => (
        <Card key={year}>
          <CardHeader className="flex flex-row items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              {year} <BaselineMark />
            </h2>
            {year === api.oldest && (
              <Button type="button" variant="ghost" size="sm" onClick={api.removeOldest}>
                Remove {year}
              </Button>
            )}
          </CardHeader>
          <CardContent>
            <YearFields api={api} year={year} accounts={accounts} />
          </CardContent>
        </Card>
      ))}
      <AddOlder api={api} budgeting={budgeting} />
      {api.years.length > 0 && (
        <div className="flex gap-2">
          <Button type="button">Save Baseline</Button>
          <Button type="button" variant="ghost" onClick={api.removeAll}>
            Remove all years
          </Button>
        </div>
      )}
    </div>
  );
}

/** B: a tab per year, each its own form with its own Save. */
function Tabs({ api, accounts, budgeting }: { api: RunApi; accounts: Account[]; budgeting: boolean }) {
  const [picked, setPicked] = useState<number | undefined>();
  const selected = picked !== undefined && api.run[picked] ? picked : api.years.at(-1);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        {api.canAdd && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              api.add();
              setPicked(api.nextOlder);
            }}
          >
            + {api.nextOlder}
          </Button>
        )}
        {api.years.map((year) => (
          <Button
            key={year}
            type="button"
            size="sm"
            variant={year === selected ? "default" : "ghost"}
            onClick={() => setPicked(year)}
          >
            {year}
          </Button>
        ))}
        {budgeting && <span className="text-xs text-muted-foreground">→ your budget starts {api.years.at(-1)! + 1}</span>}
      </div>
      {selected === undefined ? (
        <AddOlder api={api} budgeting={budgeting} />
      ) : (
        <Card>
          <CardHeader>
            <h2 className="flex items-center gap-2 font-semibold">
              Baseline {selected} <BaselineMark />
            </h2>
            <CardDescription className="text-xs">
              {selected === api.oldest && api.years.length > 1
                ? "Your oldest Baseline: nothing to compare it with."
                : selected === api.years.at(-1)
                  ? "Your first budget year is compared with this one."
                  : `Compared with ${selected - 1}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <YearFields api={api} year={selected} accounts={accounts} />
            <div className="flex gap-2">
              <Button type="button">Save {selected}</Button>
              {selected === api.oldest ? (
                <Button type="button" variant="ghost" onClick={api.removeOldest}>
                  Remove {selected}
                </Button>
              ) : (
                <span className="self-center text-xs text-muted-foreground">
                  Remove {api.oldest} first: the years must run up to your budget.
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** C: a grid, accounts down, years across (oldest left), saved together. */
function Grid({ api, accounts, budgeting }: { api: RunApi; accounts: Account[]; budgeting: boolean }) {
  if (api.years.length === 0) return <AddOlder api={api} budgeting={budgeting} />;
  const row = (label: React.ReactNode, cell: (year: number) => React.ReactNode) => (
    <tr className="border-b">
      <td className="py-2 pr-4">{label}</td>
      {api.canAdd && <td />}
      {api.years.map((year) => (
        <td key={year} className="px-1 py-2">
          {cell(year)}
        </td>
      ))}
    </tr>
  );
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="border-b text-left">
              <th />
              {api.canAdd && (
                <th className="px-1">
                  <Button type="button" variant="outline" size="sm" onClick={api.add}>
                    + {api.nextOlder}
                  </Button>
                </th>
              )}
              {api.years.map((year) => (
                <th key={year} className="px-1 py-2">
                  <span className="flex items-center gap-1">
                    {year}
                    {year === api.oldest && (
                      <button type="button" className="text-muted-foreground" onClick={api.removeOldest} title={`Remove ${year}`}>
                        ×
                      </button>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row("Income", (year) => (
              <Input value={api.run[year]!.income} onChange={(e) => api.set(year, { income: e.target.value })} />
            ))}
            {row("Expenses", (year) => (
              <Input value={api.run[year]!.expenses} onChange={(e) => api.set(year, { expenses: e.target.value })} />
            ))}
            <tr>
              <td colSpan={api.years.length + 2} className="pt-4 font-semibold">
                Balances on Dec 31
              </td>
            </tr>
            {accounts.map((account) => (
              <tr key={account.id} className="border-b">
                <td className="py-2 pr-4">
                  <AccountLabel account={account} />
                </td>
                {api.canAdd && <td />}
                {api.years.map((year) => (
                  <td key={year} className="px-1 py-2">
                    <Input
                      value={api.run[year]!.balances[account.id] ?? ""}
                      placeholder={api.carried(year, account.id).replace(/ \(from \d+\)/, "")}
                      onChange={(e) => api.setBalance(year, account.id, e.target.value)}
                      className="w-32"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex gap-2">
          <Button type="button">Save Baseline</Button>
          <Button type="button" variant="ghost" onClick={api.removeAll}>
            Remove all years
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

const VARIANTS = [
  { key: "A", name: "Stacked sections" },
  { key: "B", name: "Year tabs" },
  { key: "C", name: "Grid" },
];

export function BaselineRunPrototype(props: Props) {
  const variant = useSearchParams().get("variant") ?? "A";
  const api = useRun(props);
  const shared = { api, accounts: props.accounts, budgeting: props.budgeting };
  return (
    <>
      {variant === "A" && <Stacked {...shared} />}
      {variant === "B" && <Tabs {...shared} />}
      {variant === "C" && <Grid {...shared} />}
      <pre className="mb-16 rounded bg-muted p-2 text-xs">
        {JSON.stringify({ newestYear: props.newestYear, budgeting: props.budgeting, years: api.years, run: api.run }, null, 1)}
      </pre>
      <PrototypeSwitcher variants={VARIANTS} />
    </>
  );
}
