"use client";

import type { Account, Collection, Transfer } from "@adulting/api";
import { counted, formatCalendarDate, formatCents, isCashAccount, textFromCents } from "@adulting/shared";
import {
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  transferCreateSchema,
  transferUpdateSchema,
  type TransferFilter,
} from "@adulting/validation";
import Link from "next/link";
import { Field } from "@/components/forms/field";
import { FormDialog } from "@/components/forms/form-dialog";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { DeleteButton } from "@/components/forms/delete-button";
import { transferFields } from "./finance-text";
import { ListFilters } from "./list-filters";
import { AccountOptions, CollectionOptions, accountName } from "./transaction-list";
import { useApiAction } from "@/components/forms/use-api-action";

type Collections = { collections: Collection[] };

const isCash = (account: Account) => isCashAccount(account.type);
const anyAccount = () => true;

export function TransferFilters({
  filters,
  thisMonth,
  collections,
}: Collections & { filters: TransferFilter; thisMonth: string }) {
  const labels = [
    accountName(collections, filters.accountId),
    collections.find((collection) => collection.id === filters.collectionId)?.name,
  ].filter((label) => label !== undefined);

  return (
    <ListFilters action="/finance/transfers" filters={filters} thisMonth={thisMonth} labels={labels}>
      <Field label="Account (from or to)">
        <NativeSelect name="accountId" defaultValue={filters.accountId ?? ""}>
          <option value="">All accounts</option>
          <AccountOptions collections={collections} include={anyAccount} />
        </NativeSelect>
      </Field>
      <Field label="Collection (from or to)">
        <NativeSelect name="collectionId" defaultValue={filters.collectionId ?? ""}>
          <option value="">All collections</option>
          <CollectionOptions collections={collections} />
        </NativeSelect>
      </Field>
    </ListFilters>
  );
}

function TransferFields({ transfer, today, collections }: Collections & { transfer?: Transfer; today: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Date">
        <Input name="date" type="date" defaultValue={transfer?.date ?? today} />
      </Field>
      <Field label="Amount">
        <Input
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 500.00"
          defaultValue={transfer ? textFromCents(transfer.amountCents) : undefined}
        />
      </Field>
      <Field label="From">
        <NativeSelect name="fromAccountId" defaultValue={transfer?.fromAccountId ?? ""}>
          <option value="" disabled>
            Choose a cash account
          </option>
          <AccountOptions collections={collections} include={isCash} />
        </NativeSelect>
      </Field>
      <Field label="To">
        <NativeSelect name="toAccountId" defaultValue={transfer?.toAccountId ?? ""}>
          <option value="" disabled>
            Choose an account
          </option>
          <AccountOptions collections={collections} include={anyAccount} />
        </NativeSelect>
      </Field>
      <Field label="Description (optional)" className="sm:col-span-2">
        <Input
          name="description"
          placeholder="e.g. Monthly savings"
          maxLength={TRANSACTION_DESCRIPTION_MAX_LENGTH}
          defaultValue={transfer?.description}
        />
      </Field>
    </div>
  );
}

/** `transfers` come filtered, newest first. */
export function TransferList({
  transfers,
  collections,
  today,
}: Collections & { transfers: Transfer[]; today: string }) {
  const total = transfers.reduce((sum, transfer) => sum + transfer.amountCents, 0);
  const accountCount = collections.reduce((count, collection) => count + collection.accounts.length, 0);
  const hasCashAccount = collections.some((collection) => collection.accounts.some(isCash));

  return (
    <div className="flex flex-col gap-6">
      {hasCashAccount && accountCount > 1 ? (
        <div>
          <NewTransferDialog collections={collections} today={today} />
        </div>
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
          <h2 className="text-lg font-semibold">{counted(transfers.length, "transfer")}</h2>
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

function NewTransferDialog({ collections, today }: Collections & { today: string }) {
  return (
    <FormDialog
      title="Record a transfer"
      submitLabel="Add"
      trigger={<Button>Record a transfer</Button>}
      save={(form, submit) =>
        submit(transferCreateSchema, transferFields(form), (json) => getApiClient().api.v1.transfers.$post({ json }))
      }
    >
      <TransferFields collections={collections} today={today} />
    </FormDialog>
  );
}

function TransferRow({ transfer, collections, today }: Collections & { transfer: Transfer; today: string }) {
  const { run, error, pending } = useApiAction();
  const param = { id: transfer.id };
  const accounts = collections.flatMap((collection) => collection.accounts);
  const describe = (accountId: string) => {
    const account = accounts.find((candidate) => candidate.id === accountId);
    const collection = collections.find((candidate) => candidate.id === account?.collectionId);
    return collection ? `${account?.name} (${collection.name})` : account?.name;
  };
  const between = `${describe(transfer.fromAccountId)} → ${describe(transfer.toAccountId)}`;
  const name = transfer.description || "Transfer";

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
          <FormDialog
            title={`Edit ${name}`}
            trigger={
              <Button variant="ghost" size="sm">
                Edit
              </Button>
            }
            save={(form, submit) =>
              submit(transferUpdateSchema, transferFields(form), (json) =>
                getApiClient().api.v1.transfers[":id"].$patch({ param, json }),
              )
            }
          >
            <TransferFields transfer={transfer} collections={collections} today={today} />
          </FormDialog>
          <DeleteButton
            what="transfer"
            confirmation={`Delete the ${formatCents(transfer.amountCents)} transfer from ${formatCalendarDate(transfer.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1.transfers[":id"].$delete({ param }))}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}
