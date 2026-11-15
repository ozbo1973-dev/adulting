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
import { FormDialog } from "@/components/forms/form-dialog";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { BaselineMark, BaselineNote } from "./baseline-mark";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";

/** What a balance is called: a liability's is the positive amount owed. */
function balanceLabel(account: AccountWithSnapshots) {
  return accountKind(account.type) === "liability" ? "Amount owed" : "Balance";
}

/** The date and amount fields of a snapshot form, as the API takes them. */
function snapshotFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return { date: data.get("date"), amountCents: centsFromText(String(data.get("amount") ?? "")) };
}

/** A snapshot form's date and amount, empty but for today for a new one. `idPrefix` keeps each form's labels apart. */
function SnapshotFields({
  idPrefix,
  label,
  snapshot,
  today,
}: {
  idPrefix: string;
  label: string;
  snapshot?: BalanceSnapshot;
  today?: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-date`}>Date</Label>
        <Input id={`${idPrefix}-date`} name="date" type="date" defaultValue={snapshot?.date ?? today} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-amount`}>{label}</Label>
        <Input
          id={`${idPrefix}-amount`}
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 1,234.56"
          defaultValue={snapshot ? textFromCents(snapshot.amountCents) : undefined}
        />
      </div>
    </div>
  );
}

/**
 * An Account's latest balance and its Balance Snapshot history, newest first, each with its change from the
 * one before, with a button to record one and each row's edit and delete.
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
            <p className="text-sm text-muted-foreground">No balance yet. Record one below.</p>
          )}
        </CardContent>
      </Card>
      <div>
        <NewSnapshotDialog account={account} today={today} />
      </div>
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

function NewSnapshotDialog({ account, today }: { account: AccountWithSnapshots; today: string }) {
  return (
    <FormDialog
      title="Record a balance"
      submitLabel="Add"
      trigger={<Button>Record a balance</Button>}
      save={(form, submit) =>
        submit(balanceSnapshotCreateSchema, { accountId: account.id, ...snapshotFields(form) }, (json) =>
          getApiClient().api.v1["balance-snapshots"].$post({ json }),
        )
      }
    >
      <SnapshotFields idPrefix="new-snapshot" label={balanceLabel(account)} today={today} />
    </FormDialog>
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
  const { run, error, pending } = useApiAction();
  const param = { id: snapshot.id };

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
            <FormDialog
              title={`Edit the balance for ${formatCalendarDate(snapshot.date)}`}
              trigger={
                <Button variant="ghost" size="sm">
                  Edit
                </Button>
              }
              save={(form, submit) =>
                submit(balanceSnapshotUpdateSchema, snapshotFields(form), (json) =>
                  getApiClient().api.v1["balance-snapshots"][":id"].$patch({ param, json }),
                )
              }
            >
              <SnapshotFields idPrefix={`snapshot-${snapshot.id}`} label={label} snapshot={snapshot} />
            </FormDialog>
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
