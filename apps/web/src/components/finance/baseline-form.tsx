"use client";

import type { Account, Baseline } from "@adulting/api";
import { accountKind, accountTypeLabel } from "@adulting/shared";
import { baselineInputSchema } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { useConfirm } from "@/components/forms/use-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getApiClient } from "@/lib/api-client";
import {
  baselineInput,
  carriedBalance,
  gridError,
  gridYears,
  invalidRunMessage,
  newerYear,
  olderYear,
  withoutOldest,
  withYear,
  type GridCell,
  type GridYear,
} from "./baseline-grid";
import { removeAllConfirmation } from "./baseline-text";

/**
 * The Baseline run as a grid: Income, Expenses, then each Account's Dec 31 balance down the side, and a column per
 * year, oldest on the left. Years are added and the oldest removed here; nothing changes until Save Baseline saves
 * the whole run.
 */
export function BaselineForm({
  run,
  accounts,
  newestAllowed,
}: {
  /** The saved run, oldest first. */
  run: Baseline[];
  accounts: Account[];
  /** The newest year a Baseline can be for: the year before the first Budget Month, or last year with none. */
  newestAllowed: number;
}) {
  const router = useRouter();
  const [years, setYears] = useState(() => gridYears(run));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; cell?: GridCell }>();
  const { ask, dialog } = useConfirm();
  const older = olderYear(years, newestAllowed);
  const newer = newerYear(years, newestAllowed);
  // The label column, a column per year, and the "+ YYYY" columns shown.
  const columns = 1 + years.length + (older ? 1 : 0) + (newer ? 1 : 0);

  /** Changes the run as typed, clearing the last refusal: it was about what was there before. */
  function change(next: GridYear[]) {
    setYears(next);
    setError(undefined);
  }

  function update(year: string, edit: (column: GridYear) => GridYear) {
    change(years.map((column) => (column.year === year ? edit(column) : column)));
  }

  /** Sends `call`, refreshing the page when it succeeds and showing what was refused when it doesn't. */
  async function send(call: () => Promise<Response>) {
    setPending(true);
    setError(undefined);
    const res = await call().catch(() => undefined);
    setPending(false);
    if (res?.ok) {
      router.refresh();
      return true;
    }
    setError(gridError(await res?.json().catch(() => undefined), accounts));
    return false;
  }

  async function save() {
    // Every year removed with ×: saving removes them all, so it asks as Remove all years does.
    if (years.length === 0) {
      await removeAll();
      return;
    }
    const parsed = baselineInputSchema.safeParse(baselineInput(years));
    if (!parsed.success) {
      setError({ message: invalidRunMessage(parsed.error.issues, years) });
      return;
    }
    await send(() => getApiClient().api.v1.baseline.$put({ json: parsed.data }));
  }

  async function removeAll() {
    const message = removeAllConfirmation(run);
    if (!(await ask({ title: "Remove all years?", message, confirmLabel: "Remove", destructive: true }))) return;
    if (await send(() => getApiClient().api.v1.baseline.$delete())) setYears([]);
  }

  const addHeader = (year: string | undefined) =>
    year && (
      <th className="px-1 py-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Add ${year}`}
          disabled={pending}
          onClick={() => change(withYear(years, year))}
        >
          + {year}
        </Button>
      </th>
    );
  const row = (label: React.ReactNode, cell: (column: GridYear) => React.ReactNode, key?: string) => (
    <tr key={key} className="border-b align-middle">
      <th scope="row" className="py-2 pr-4 text-left font-normal">
        {label}
      </th>
      {older && <td />}
      {years.map((column) => (
        <td key={column.year} className="px-1 py-2">
          {cell(column)}
        </td>
      ))}
      {newer && <td />}
    </tr>
  );

  return (
    <Card>
      {dialog}
      {years.length === 0 && run.length === 0 ? (
        <CardContent>
          <Button type="button" variant="outline" onClick={() => older && change(withYear(years, older))}>
            Add a Baseline for {older}
          </Button>
        </CardContent>
      ) : (
        <>
          <CardContent className="flex flex-col gap-4">
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <td />
                    {addHeader(older)}
                    {years.map((column, index) => (
                      <th key={column.year} scope="col" className="px-1 py-2">
                        <span className="flex items-center gap-1">
                          {column.year}
                          {index === 0 && (
                            <button
                              type="button"
                              className="px-1 text-muted-foreground hover:text-foreground"
                              aria-label={`Remove ${column.year}`}
                              title={`Remove ${column.year}`}
                              disabled={pending}
                              onClick={() => change(withoutOldest(years))}
                            >
                              ×
                            </button>
                          )}
                        </span>
                      </th>
                    ))}
                    {addHeader(newer)}
                  </tr>
                </thead>
                <tbody>
                  {row("Income", (column) => (
                    <Input
                      aria-label={`Income for ${column.year}`}
                      inputMode="decimal"
                      value={column.income}
                      onChange={(event) => update(column.year, (each) => ({ ...each, income: event.target.value }))}
                      className="w-32"
                    />
                  ))}
                  {row("Expenses", (column) => (
                    <Input
                      aria-label={`Expenses for ${column.year}`}
                      inputMode="decimal"
                      value={column.expenses}
                      onChange={(event) => update(column.year, (each) => ({ ...each, expenses: event.target.value }))}
                      className="w-32"
                    />
                  ))}
                  <tr>
                    <th scope="rowgroup" colSpan={columns} className="pt-4 pb-1 text-left font-semibold">
                      Balances on Dec 31
                    </th>
                  </tr>
                  {accounts.length === 0 && (
                    <tr>
                      <td colSpan={columns} className="py-2 text-muted-foreground">
                        There are no accounts yet.
                      </td>
                    </tr>
                  )}
                  {accounts.map((account) =>
                    row(
                      <span className="flex flex-col">
                        <span>{account.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {accountTypeLabel(account.type)}
                          {accountKind(account.type) === "liability" && " · amount owed"}
                        </span>
                      </span>,
                      (column) => (
                        <Input
                          aria-label={`${account.name}, ${column.year}`}
                          aria-invalid={error?.cell?.year === column.year && error.cell.accountId === account.id}
                          inputMode="decimal"
                          value={column.balances[account.id] ?? ""}
                          placeholder={carriedBalance(years, column.year, account.id)}
                          onChange={(event) =>
                            update(column.year, (each) => ({
                              ...each,
                              balances: { ...each.balances, [account.id]: event.target.value },
                            }))
                          }
                          className="w-32"
                        />
                      ),
                      account.id,
                    ),
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" disabled={pending} onClick={() => void save()}>
                Save Baseline
              </Button>
              {run.length > 0 && (
                <Button type="button" variant="ghost" disabled={pending} onClick={() => void removeAll()}>
                  Remove all years
                </Button>
              )}
            </div>
            {error && <FormMessage tone="error">{error.message}</FormMessage>}
          </CardContent>
        </>
      )}
    </Card>
  );
}
