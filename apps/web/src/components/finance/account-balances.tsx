"use client";

import type { AccountWithSnapshots, BalanceSnapshot } from "@adulting/api";
import {
  accountKind,
  balanceAsOf,
  centsFromText,
  changeLabel,
  formatCalendarDate,
  formatCents,
  textFromCents,
  type AccountKind,
} from "@adulting/shared";
import { balanceSnapshotCreateSchema, balanceSnapshotUpdateSchema } from "@adulting/validation";
import Link from "next/link";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { BaselineMark, BaselineNote } from "./baseline-mark";
import { DeleteButton } from "./delete-button";
import { useApiAction } from "./use-api-action";

/** What a balance is called: a liability's is the positive amount owed. */
function balanceLabel(account: AccountWithSnapshots) {
  return accountKind(account.type) === "liability" ? "Amount owed" : "Balance";
}

/** The date and amount fields of a snapshot form, as the API takes them. */
function snapshotFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return { date: data.get("date"), amountCents: centsFromText(String(data.get("amount") ?? "")) };
}

/**
 * An Account's latest balance and its Balance Snapshot history, newest first, each with its change from the
 * one before, changed in place.
 */
export function AccountBalances({ account, today }: { account: AccountWithSnapshots; today: string }) {
  const latest = balanceAsOf(account.snapshots, today);

  return (
    <div className="flex flex-col gap-6">
      <Card className="gap-1">
        <CardHeader>
          <h2 className="text-sm font-medium text-muted-foreground">{balanceLabel(account)}</h2>
        </CardHeader>
        <CardContent className="flex flex-col gap-1">
          {latest ? (
            <>
              <p className="text-3xl font-semibold tabular-nums">{formatCents(latest.amountCents)}</p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                As of {formatCalendarDate(latest.date)}
                {latest.baseline && <BaselineMark />}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No balance yet. Add one below.</p>
          )}
        </CardContent>
      </Card>
      <NewSnapshotForm account={account} today={today} />
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">History</h2>
        </CardHeader>
        <CardContent>
          {account.snapshots.length === 0 ? (
            <EmptyState>No balances recorded for this account yet.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">{balanceLabel(account)}</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.snapshots.map((snapshot, index) => (
                  <SnapshotRow
                    key={snapshot.id}
                    snapshot={snapshot}
                    previous={account.snapshots[index + 1]}
                    kind={accountKind(account.type)}
                    label={balanceLabel(account)}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {account.snapshots.some((snapshot) => snapshot.baseline) && (
          <CardFooter>
            <BaselineNote />
          </CardFooter>
        )}
      </Card>
    </div>
  );
}

function NewSnapshotForm({ account, today }: { account: AccountWithSnapshots; today: string }) {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = balanceSnapshotCreateSchema.safeParse({ accountId: account.id, ...snapshotFields(form) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1["balance-snapshots"].$post({ json: parsed.data }))) form.reset();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record a balance</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-snapshot-date">Date</Label>
              <Input id="new-snapshot-date" name="date" type="date" defaultValue={today} className="sm:w-44" />
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="new-snapshot-amount">{balanceLabel(account)}</Label>
              <Input id="new-snapshot-amount" name="amount" inputMode="decimal" placeholder="e.g. 1,234.56" />
            </div>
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

/** One snapshot; `previous`, the one dated before it, if any, gives its change. */
function SnapshotRow({
  snapshot,
  previous,
  kind,
  label,
}: {
  snapshot: BalanceSnapshot;
  previous?: BalanceSnapshot;
  kind: AccountKind;
  label: string;
}) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: snapshot.id };

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = balanceSnapshotUpdateSchema.safeParse(snapshotFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1["balance-snapshots"][":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <TableRow>
        <TableCell colSpan={4} className="whitespace-normal">
          <form onSubmit={onSave} className="flex flex-wrap gap-2 py-1 sm:flex-nowrap">
            <Input name="date" type="date" aria-label="Date" defaultValue={snapshot.date} className="sm:w-44" />
            <Input
              name="amount"
              aria-label={label}
              inputMode="decimal"
              defaultValue={textFromCents(snapshot.amountCents)}
              autoFocus
            />
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </form>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </TableCell>
      </TableRow>
    );
  }

  return (
    <TableRow>
      <TableCell className="text-muted-foreground">
        <span className="flex items-center gap-2">
          {formatCalendarDate(snapshot.date)}
          {snapshot.baseline && <BaselineMark />}
        </span>
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">{formatCents(snapshot.amountCents)}</TableCell>
      <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
        {previous && changeLabel(kind, snapshot.amountCents - previous.amountCents)}
      </TableCell>
      <TableCell>
        {snapshot.baseline ? (
          // A Baseline balance changes only with the Baseline.
          <Link href="/finance/baseline" className="text-sm underline underline-offset-4">
            Edit Baseline
          </Link>
        ) : (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton
              confirmation={`Delete the balance for ${formatCalendarDate(snapshot.date)}?`}
              disabled={pending}
              onConfirm={() => run(() => getApiClient().api.v1["balance-snapshots"][":id"].$delete({ param }))}
            />
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
