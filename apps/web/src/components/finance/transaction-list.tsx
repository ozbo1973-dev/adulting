"use client";

import type { Account, Category, Collection, Transaction } from "@adulting/api";
import {
  CATEGORY_TYPES,
  accountKind,
  byStanding,
  centsFromText,
  formatCalendarDate,
  formatCents,
  isCashAccount,
  textFromCents,
  type TransactionPrefill,
} from "@adulting/shared";
import {
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  transactionCreateSchema,
  transactionUpdateSchema,
  type TransactionFilter,
} from "@adulting/validation";
import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiClient } from "@/lib/api-client";
import { CategoryName } from "./archived-mark";
import { categoryTypeHeadings } from "./category-figures";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";

/** The Budget's Accounts, Categories and their names, for picking and showing them. */
type BudgetParts = { collections: Collection[]; categories: Category[] };

/** Options for each Collection's Accounts that `include` allows, under the Collection's name. */
export function AccountOptions({ collections, include }: { collections: Collection[]; include: (account: Account) => boolean }) {
  return collections.map((collection) => {
    const accounts = collection.accounts.filter(include);
    if (accounts.length === 0) return null;
    return (
      <optgroup key={collection.id} label={collection.name}>
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
      </optgroup>
    );
  });
}

/** Options for `categories`: active ones by type, then archived ones, marked, under their own heading. */
function CategoryOptions({ categories }: { categories: Category[] }) {
  const { active, archived } = byStanding(categories);
  return (
    <>
      {CATEGORY_TYPES.map((type) => (
        <optgroup key={type} label={categoryTypeHeadings[type]}>
          {active[type].map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </optgroup>
      ))}
      {archived.length > 0 && (
        <optgroup label="Archived">
          {archived.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name} (archived)
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

/** The Transactions table's column count, which a row being edited spans. */
const COLUMNS = 6;

const isLiability = (account: Account) => accountKind(account.type) === "liability";

/** Narrows the list by month, Category, Account and Collection, and searches descriptions; the filters live in the URL. */
export function TransactionFilters({ filters, collections, categories }: BudgetParts & { filters: TransactionFilter }) {
  return (
    <Card>
      <CardContent>
        {/* Remounted per filter set, so the fields show the filters in the URL after each navigation. */}
        <Form key={JSON.stringify(filters)} action="/finance/transactions" className="flex flex-col gap-3">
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
              <Label htmlFor="filter-category">Category</Label>
              <NativeSelect id="filter-category" name="categoryId" defaultValue={filters.categoryId ?? ""}>
                <option value="">All categories</option>
                <CategoryOptions categories={categories} />
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-account">Account</Label>
              <NativeSelect id="filter-account" name="accountId" defaultValue={filters.accountId ?? ""}>
                <option value="">All accounts</option>
                <AccountOptions collections={collections} include={(account) => isCashAccount(account.type)} />
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="filter-collection">Collection</Label>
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
            <Link href="/finance/transactions" className="text-sm underline-offset-4 hover:underline">
              This month
            </Link>
          </div>
        </Form>
      </CardContent>
    </Card>
  );
}

/** A Transaction form's fields, as the API takes them; no liability means it isn't a payment. */
export function transactionFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    date: data.get("date"),
    amountCents: centsFromText(String(data.get("amount") ?? "")),
    description: data.get("description"),
    categoryId: data.get("categoryId"),
    accountId: data.get("accountId"),
    liabilityAccountId: data.get("liabilityAccountId") || null,
  };
}

/**
 * The fields of a Transaction, filled from `transaction`: one being edited, or one offered prefilled, whose blanks
 * (null) are left empty. Empty for a new one. `idPrefix` keeps each form's labels to its own fields.
 */
export function TransactionFields({
  idPrefix,
  transaction,
  today,
  collections,
  categories,
}: BudgetParts & { idPrefix: string; transaction?: TransactionPrefill; today: string }) {
  const id = (field: string) => `${idPrefix}-${field}`;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("date")}>Date</Label>
        <Input id={id("date")} name="date" type="date" defaultValue={transaction?.date ?? today} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("amount")}>Amount</Label>
        <Input
          id={id("amount")}
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 84.12"
          defaultValue={
            transaction === undefined || transaction.amountCents === null ? undefined : textFromCents(transaction.amountCents)
          }
        />
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("description")}>Description</Label>
        <Input
          id={id("description")}
          name="description"
          placeholder="e.g. Corner market"
          maxLength={TRANSACTION_DESCRIPTION_MAX_LENGTH}
          defaultValue={transaction?.description}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("category")}>Category</Label>
        <NativeSelect id={id("category")} name="categoryId" defaultValue={transaction?.categoryId ?? ""}>
          <option value="" disabled>
            Choose a category
          </option>
          {/* An archived Category takes no new Transactions, but one already in it keeps showing it. */}
          <CategoryOptions
            categories={categories.filter((category) => !category.archived || category.id === transaction?.categoryId)}
          />
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id("account")}>Account</Label>
        <NativeSelect id={id("account")} name="accountId" defaultValue={transaction?.accountId ?? ""}>
          <option value="" disabled>
            Choose a cash account
          </option>
          <AccountOptions collections={collections} include={(account) => isCashAccount(account.type)} />
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("liability")}>Pays off (card or loan payments only)</Label>
        <NativeSelect id={id("liability")} name="liabilityAccountId" defaultValue={transaction?.liabilityAccountId ?? ""}>
          <option value="">Nothing</option>
          <AccountOptions collections={collections} include={isLiability} />
        </NativeSelect>
      </div>
    </div>
  );
}

/** The filtered Transactions, newest first, with totals, a form to record one and every change made in place. */
export function TransactionList({
  transactions,
  collections,
  categories,
  today,
}: BudgetParts & { transactions: Transaction[]; today: string }) {
  const categoryOf = new Map(categories.map((category) => [category.id, category]));
  const total = (type: "income" | "expense") =>
    transactions
      .filter((transaction) => categoryOf.get(transaction.categoryId)?.type === type)
      .reduce((sum, transaction) => sum + transaction.amountCents, 0);
  const hasCashAccount = collections.some((collection) => collection.accounts.some((account) => isCashAccount(account.type)));

  return (
    <div className="flex flex-col gap-6">
      {hasCashAccount && categories.some((category) => !category.archived) ? (
        <NewTransactionForm collections={collections} categories={categories} today={today} />
      ) : (
        <EmptyState>
          To record transactions, first add a checking, savings or cash{" "}
          <Link href="/finance/accounts" className="underline underline-offset-4">
            account
          </Link>{" "}
          and some{" "}
          <Link href="/finance/categories" className="underline underline-offset-4">
            categories
          </Link>
          .
        </EmptyState>
      )}
      <Card>
        <CardHeader className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-lg font-semibold">
            {transactions.length === 1 ? "1 transaction" : `${transactions.length} transactions`}
          </h2>
          <dl className="flex gap-4 text-sm tabular-nums">
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Income</dt>
              <dd className="font-semibold">{formatCents(total("income"))}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Expenses</dt>
              <dd className="font-semibold">{formatCents(total("expense"))}</dd>
            </div>
          </dl>
        </CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <EmptyState>No transactions match.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((transaction) => (
                  <TransactionRow
                    key={transaction.id}
                    transaction={transaction}
                    collections={collections}
                    categories={categories}
                    today={today}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function NewTransactionForm({ collections, categories, today }: BudgetParts & { today: string }) {
  const { submit, error, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const saved = await submit(transactionCreateSchema, transactionFields(form), (json) =>
      getApiClient().api.v1.transactions.$post({ json }),
    );
    if (saved) form.reset();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record a transaction</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} aria-label="Record a transaction" className="flex flex-col gap-3">
          <TransactionFields idPrefix="new-transaction" collections={collections} categories={categories} today={today} />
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

function TransactionRow({
  transaction,
  collections,
  categories,
  today,
}: BudgetParts & { transaction: Transaction; today: string }) {
  const { run, submit, error, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: transaction.id };
  const accounts = collections.flatMap((collection) => collection.accounts);
  const account = accounts.find((candidate) => candidate.id === transaction.accountId);
  const collection = collections.find((candidate) => candidate.id === account?.collectionId);
  const paid = accounts.find((candidate) => candidate.id === transaction.liabilityAccountId);
  const category = categories.find((candidate) => candidate.id === transaction.categoryId);
  const sign = category?.type === "income" ? "+" : "−";

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await submit(transactionUpdateSchema, transactionFields(event.currentTarget), (json) =>
      getApiClient().api.v1.transactions[":id"].$patch({ param, json }),
    );
    if (saved) setEditing(false);
  }

  if (editing) {
    return (
      <TableRow>
        <TableCell colSpan={COLUMNS} className="whitespace-normal">
          <form onSubmit={onSave} aria-label={`Edit ${transaction.description}`} className="flex flex-col gap-3 py-2">
            <TransactionFields
              idPrefix={`transaction-${transaction.id}`}
              transaction={transaction}
              collections={collections}
              categories={categories}
              today={today}
            />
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
      <TableCell className="text-muted-foreground">{formatCalendarDate(transaction.date)}</TableCell>
      <TableCell className="font-medium">
        {transaction.description}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </TableCell>
      <TableCell>{category && <CategoryName category={category} />}</TableCell>
      <TableCell>
        {account?.name}
        {collection ? ` (${collection.name})` : null}
        {paid && <span className="block text-xs text-muted-foreground">Paid {paid.name}</span>}
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        {sign}
        {formatCents(transaction.amountCents)}
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <DeleteButton
            confirmation={`Delete "${transaction.description}" from ${formatCalendarDate(transaction.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1.transactions[":id"].$delete({ param }))}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}
