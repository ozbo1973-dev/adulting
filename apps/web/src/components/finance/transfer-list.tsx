"use client";

import type { Account, Collection, Transfer } from "@adulting/api";
import { centsFromText, formatCalendarDate, formatCents, isCashAccount, textFromCents } from "@adulting/shared";
import {
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  transferCreateSchema,
  transferUpdateSchema,
  type TransferFilter,
} from "@adulting/validation";
import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { DeleteButton } from "./delete-button";
import { AccountOptions } from "./transaction-list";
import { useApiAction } from "./use-api-action";

type Collections = { collections: Collection[] };

/** The Transfers table's column count, which a row being edited spans. */
const COLUMNS = 5;

const isCash = (account: Account) => isCashAccount(account.type);
const anyAccount = () => true;

/** Narrows the list by month, Account and Collection, and searches descriptions; the filters live in the URL. */
export function TransferFilters({ filters, collections }: Collections & { filters: TransferFilter }) {
  return (
    <Card>
      <CardContent>
        {/* Remounted per filter set, so the fields show the filters in the URL after each navigation. */}
        <Form key={JSON.stringify(filters)} action="/finance/transfers" className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-month">Month (leave blank for all)</Label>
              <Input id="filter-month" name="month" type="month" defaultValue={filters.month ?? ""} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-q">Search descriptions</Label>
              <Input id="filter-q" name="q" type="search" defaultValue={filters.q ?? ""} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-account">Account (from or to)</Label>
              <NativeSelect id="filter-account" name="accountId" defaultValue={filters.accountId ?? ""}>
                <option value="">All accounts</option>
                <AccountOptions collections={collections} include={anyAccount} />
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-collection">Collection (from or to)</Label>
              <NativeSelect id="filter-collection" name="collectionId" defaultValue={filters.collectionId ?? ""}>
                <option value="">All collections</option>
                {collections.map((collection) => (
                  <option key={collection.id} value={collection.id}>
                    {collection.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline">
              Filter
            </Button>
            <Link href="/finance/transfers" className="text-sm underline-offset-4 hover:underline">
              This month
            </Link>
          </div>
        </Form>
      </CardContent>
    </Card>
  );
}

/** A Transfer form's fields, as the API takes them. */
function transferFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    date: data.get("date"),
    amountCents: centsFromText(String(data.get("amount") ?? "")),
    description: data.get("description") ?? undefined,
    fromAccountId: data.get("fromAccountId"),
    toAccountId: data.get("toAccountId"),
  };
}

/** The fields of a Transfer, empty for a new one. `idPrefix` keeps each form's labels to its own fields. */
function TransferFields({
  idPrefix,
  transfer,
  today,
  collections,
}: Collections & { idPrefix: string; transfer?: Transfer; today: string }) {
  const id = (field: string) => `${idPrefix}-${field}`;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("date")}>Date</Label>
        <Input id={id("date")} name="date" type="date" defaultValue={transfer?.date ?? today} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("amount")}>Amount</Label>
        <Input
          id={id("amount")}
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 500.00"
          defaultValue={transfer ? textFromCents(transfer.amountCents) : undefined}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("from")}>From</Label>
        <NativeSelect id={id("from")} name="fromAccountId" defaultValue={transfer?.fromAccountId ?? ""}>
          <option value="" disabled>
            Choose a cash account
          </option>
          <AccountOptions collections={collections} include={isCash} />
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("to")}>To</Label>
        <NativeSelect id={id("to")} name="toAccountId" defaultValue={transfer?.toAccountId ?? ""}>
          <option value="" disabled>
            Choose an account
          </option>
          <AccountOptions collections={collections} include={anyAccount} />
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("description")}>Description (optional)</Label>
        <Input
          id={id("description")}
          name="description"
          placeholder="e.g. Monthly savings"
          maxLength={TRANSACTION_DESCRIPTION_MAX_LENGTH}
          defaultValue={transfer?.description}
        />
      </div>
    </div>
  );
}

/** The filtered Transfers, newest first, with their total, a form to record one and every change made in place. */
export function TransferList({ transfers, collections, today }: Collections & { transfers: Transfer[]; today: string }) {
  const total = transfers.reduce((sum, transfer) => sum + transfer.amountCents, 0);
  const accountCount = collections.reduce((count, collection) => count + collection.accounts.length, 0);
  const hasCashAccount = collections.some((collection) => collection.accounts.some(isCash));

  return (
    <div className="flex flex-col gap-6">
      {hasCashAccount && accountCount > 1 ? (
        <NewTransferForm collections={collections} today={today} />
      ) : (
        <EmptyState>
          To record transfers, first add a checking, savings or cash{" "}
          <Link href="/finance/accounts" className="underline underline-offset-4">
            account
          </Link>{" "}
          and another account to move money to.
        </EmptyState>
      )}
      <Card>
        <CardHeader className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-lg font-semibold">{transfers.length === 1 ? "1 transfer" : `${transfers.length} transfers`}</h2>
          <dl className="flex gap-1 text-sm tabular-nums">
            <dt className="text-muted-foreground">Transferred</dt>
            <dd className="font-semibold">{formatCents(total)}</dd>
          </dl>
        </CardHeader>
        <CardContent>
          {transfers.length === 0 ? (
            <EmptyState>No transfers match.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>From → to</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transfers.map((transfer) => (
                  <TransferRow key={transfer.id} transfer={transfer} collections={collections} today={today} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function NewTransferForm({ collections, today }: Collections & { today: string }) {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = transferCreateSchema.safeParse(transferFields(form));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.transfers.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record a transfer</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} aria-label="Record a transfer" className="flex flex-col gap-3">
          <TransferFields idPrefix="new-transfer" collections={collections} today={today} />
          <div>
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

function TransferRow({ transfer, collections, today }: Collections & { transfer: Transfer; today: string }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: transfer.id };
  const accounts = collections.flatMap((collection) => collection.accounts);
  /** An Account's name, with its Collection's. */
  const describe = (accountId: string) => {
    const account = accounts.find((candidate) => candidate.id === accountId);
    const collection = collections.find((candidate) => candidate.id === account?.collectionId);
    return collection ? `${account?.name} (${collection.name})` : account?.name;
  };
  const between = `${describe(transfer.fromAccountId)} → ${describe(transfer.toAccountId)}`;
  const name = transfer.description || "Transfer";

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = transferUpdateSchema.safeParse(transferFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.transfers[":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <TableRow>
        <TableCell colSpan={COLUMNS} className="whitespace-normal">
          <form onSubmit={onSave} aria-label={`Edit ${name}`} className="flex flex-col gap-3 py-2">
            <TransferFields idPrefix={`transfer-${transfer.id}`} transfer={transfer} collections={collections} today={today} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                Save
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
            {error && <FormMessage tone="error">{error}</FormMessage>}
          </form>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <TableRow>
      <TableCell className="text-muted-foreground">{formatCalendarDate(transfer.date)}</TableCell>
      <TableCell className="font-medium">
        {name}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
      <TableCell>{between}</TableCell>
      <TableCell className="text-right font-medium tabular-nums">{formatCents(transfer.amountCents)}</TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <DeleteButton
            confirmation={`Delete the ${formatCents(transfer.amountCents)} transfer from ${formatCalendarDate(transfer.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1.transfers[":id"].$delete({ param }))}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}
