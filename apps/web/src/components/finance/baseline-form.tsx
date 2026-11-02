"use client";

import type { Account, Baseline } from "@adulting/api";
import { accountKind, accountTypeLabel, centsFromText, textFromCents } from "@adulting/shared";
import { baselineInputSchema } from "@adulting/validation";
import { FormMessage } from "@/components/auth/form-parts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { DeleteButton } from "./delete-button";
import { useApiAction } from "./use-api-action";

/** A typed amount in cents: undefined when blank, and NaN, which validation refuses, when it isn't an amount. */
function typedCents(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text === "" ? undefined : (centsFromText(text) ?? Number.NaN);
}

/**
 * The user's one Baseline, saved whole: the month it starts, its income and expense totals, and each
 * Account's Dec 31 balance. A blank balance means the Account has none; 0 means it was at zero.
 */
export function BaselineForm({
  baseline,
  accounts,
  defaultStartMonth,
}: {
  baseline?: Baseline;
  accounts: Account[];
  /** The start month offered for a new Baseline, "YYYY-MM". */
  defaultStartMonth: string;
}) {
  const { run, error, setError, pending } = useApiAction();
  const balanceOf = new Map(baseline?.balances.map((balance) => [balance.accountId, balance.amountCents]));

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const balances = accounts.flatMap((account) => {
      const amountCents = typedCents(data.get(`balance-${account.id}`));
      return amountCents === undefined ? [] : [{ accountId: account.id, amountCents }];
    });
    const parsed = baselineInputSchema.safeParse({
      startMonth: data.get("startMonth"),
      incomeCents: typedCents(data.get("income")),
      expenseCents: typedCents(data.get("expenses")),
      balances,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    await run(() => getApiClient().api.v1.baseline.$put({ json: parsed.data }));
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="baseline-start">Starts</Label>
            <Input
              id="baseline-start"
              name="startMonth"
              type="month"
              defaultValue={baseline?.startMonth ?? defaultStartMonth}
              className="sm:w-48"
            />
            <span className="text-xs text-muted-foreground">
              Its year must end before your first budget month. Start after January if you only have figures for part
              of it.
            </span>
          </div>
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="baseline-income">Income for the period</Label>
              <Input
                id="baseline-income"
                name="income"
                inputMode="decimal"
                placeholder="e.g. 98,400.00"
                defaultValue={baseline ? textFromCents(baseline.incomeCents) : ""}
              />
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="baseline-expenses">Expenses for the period</Label>
              <Input
                id="baseline-expenses"
                name="expenses"
                inputMode="decimal"
                placeholder="e.g. 89,650.00"
                defaultValue={baseline ? textFromCents(baseline.expenseCents) : ""}
              />
            </div>
          </div>
          <span className="text-xs text-muted-foreground">
            One total each for your whole budget, not by category or collection.
          </span>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <h2 className="font-semibold">Balances on Dec 31</h2>
          <CardDescription className="text-xs">
            Leave an account blank if it didn&rsquo;t exist yet: its first year changes from its first snapshot. Enter 0
            to have it change from zero. A liability&rsquo;s balance is the amount owed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <EmptyState>There are no accounts yet.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y">
              {accounts.map((account) => (
                <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="flex flex-col">
                    <Label htmlFor={`baseline-balance-${account.id}`}>{account.name}</Label>
                    <span className="text-xs text-muted-foreground">
                      {accountTypeLabel(account.type)}
                      {accountKind(account.type) === "liability" && " · amount owed"}
                    </span>
                  </div>
                  <Input
                    id={`baseline-balance-${account.id}`}
                    name={`balance-${account.id}`}
                    inputMode="decimal"
                    placeholder="No balance"
                    defaultValue={balanceOf.has(account.id) ? textFromCents(balanceOf.get(account.id)!) : ""}
                    className="sm:w-44"
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          Save Baseline
        </Button>
        {baseline && (
          <DeleteButton
            confirmation="Remove your Baseline and its Dec 31 balances?"
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1.baseline.$delete())}
          />
        )}
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
  );
}
