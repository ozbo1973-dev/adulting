"use client";

import type { Account, Category, Collection, Transaction } from "@adulting/api";
import {
  CATEGORY_TYPES,
  accountKind,
  byStanding,
  counted,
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
import { CategoryName } from "./archived-mark";
import { categoryTypeHeadings } from "./category-figures";
import { transactionFields } from "./finance-text";
import { ListFilters } from "./list-filters";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";

type BudgetParts = { collections: Collection[]; categories: Category[] };

export function AccountOptions({
  collections,
  include,
}: {
  collections: Collection[];
  include: (account: Account) => boolean;
}) {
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

export function accountById(collections: Collection[], id: string | null | undefined) {
  return collections.flatMap((collection) => collection.accounts).find((account) => account.id === id);
}

export function collectionById(collections: Collection[], id: string | undefined) {
  return collections.find((collection) => collection.id === id);
}

function categoryById(categories: Category[], id: string | undefined) {
  return categories.find((category) => category.id === id);
}

/** A Category's name as plain text, marked when it's archived, for a select option or a filter chip. */
function categoryLabel(category: Category) {
  return category.archived ? `${category.name} (archived)` : category.name;
}

export function CollectionOptions({ collections }: { collections: Collection[] }) {
  return collections.map((collection) => (
    <option key={collection.id} value={collection.id}>
      {collection.name}
    </option>
  ));
}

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
              {categoryLabel(category)}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

const isLiability = (account: Account) => accountKind(account.type) === "liability";

export function TransactionFilters({
  filters,
  thisMonth,
  collections,
  categories,
}: BudgetParts & { filters: TransactionFilter; thisMonth: string }) {
  const category = categoryById(categories, filters.categoryId);
  const labels = [
    category && categoryLabel(category),
    accountById(collections, filters.accountId)?.name,
    collectionById(collections, filters.collectionId)?.name,
  ].filter((label) => label !== undefined);

  return (
    <ListFilters action="/finance/transactions" filters={filters} thisMonth={thisMonth} labels={labels}>
      <Field label="Category">
        <NativeSelect name="categoryId" defaultValue={filters.categoryId ?? ""}>
          <option value="">All categories</option>
          <CategoryOptions categories={categories} />
        </NativeSelect>
      </Field>
      <Field label="Account">
        <NativeSelect name="accountId" defaultValue={filters.accountId ?? ""}>
          <option value="">All accounts</option>
          <AccountOptions collections={collections} include={(account) => isCashAccount(account.type)} />
        </NativeSelect>
      </Field>
      <Field label="Collection">
        <NativeSelect name="collectionId" defaultValue={filters.collectionId ?? ""}>
          <option value="">All collections</option>
          <CollectionOptions collections={collections} />
        </NativeSelect>
      </Field>
    </ListFilters>
  );
}

/** `transaction` is one being edited, or one offered prefilled, whose blanks (null) are left empty. */
export function TransactionFields({
  transaction,
  today,
  collections,
  categories,
}: BudgetParts & { transaction?: TransactionPrefill; today: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Date">
        <Input name="date" type="date" defaultValue={transaction?.date ?? today} />
      </Field>
      <Field label="Amount">
        <Input
          name="amount"
          inputMode="decimal"
          placeholder="e.g. 84.12"
          defaultValue={
            transaction === undefined || transaction.amountCents === null
              ? undefined
              : textFromCents(transaction.amountCents)
          }
        />
      </Field>
      <Field label="Description" className="sm:col-span-2">
        <Input
          name="description"
          placeholder="e.g. Corner market"
          maxLength={TRANSACTION_DESCRIPTION_MAX_LENGTH}
          defaultValue={transaction?.description}
        />
      </Field>
      <Field label="Category">
        <NativeSelect name="categoryId" defaultValue={transaction?.categoryId ?? ""}>
          <option value="" disabled>
            Choose a category
          </option>
          {/* An archived Category takes no new Transactions, but one already in it keeps showing it. */}
          <CategoryOptions
            categories={categories.filter((category) => !category.archived || category.id === transaction?.categoryId)}
          />
        </NativeSelect>
      </Field>
      <Field label="Account">
        <NativeSelect name="accountId" defaultValue={transaction?.accountId ?? ""}>
          <option value="" disabled>
            Choose a cash account
          </option>
          <AccountOptions collections={collections} include={(account) => isCashAccount(account.type)} />
        </NativeSelect>
      </Field>
      <Field label="Pays off (card or loan payments only)" className="sm:col-span-2">
        <NativeSelect name="liabilityAccountId" defaultValue={transaction?.liabilityAccountId ?? ""}>
          <option value="">Nothing</option>
          <AccountOptions collections={collections} include={isLiability} />
        </NativeSelect>
      </Field>
    </div>
  );
}

/** `transactions` come filtered, newest first. */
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
  const hasCashAccount = collections.some((collection) =>
    collection.accounts.some((account) => isCashAccount(account.type)),
  );

  return (
    <div className="flex flex-col gap-6">
      {hasCashAccount && categories.some((category) => !category.archived) ? (
        <div>
          <NewTransactionDialog collections={collections} categories={categories} today={today} />
        </div>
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
          <h2 className="text-lg font-semibold">{counted(transactions.length, "transaction")}</h2>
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

function NewTransactionDialog({ collections, categories, today }: BudgetParts & { today: string }) {
  return (
    <FormDialog
      title="Record a transaction"
      submitLabel="Add"
      trigger={<Button>Record a transaction</Button>}
      save={(form, submit) =>
        submit(transactionCreateSchema, transactionFields(form), (json) =>
          getApiClient().api.v1.transactions.$post({ json }),
        )
      }
    >
      <TransactionFields collections={collections} categories={categories} today={today} />
    </FormDialog>
  );
}

function TransactionRow({
  transaction,
  collections,
  categories,
  today,
}: BudgetParts & { transaction: Transaction; today: string }) {
  const { run, error, pending } = useApiAction();
  const param = { id: transaction.id };
  const account = accountById(collections, transaction.accountId);
  const collection = collectionById(collections, account?.collectionId);
  const paid = accountById(collections, transaction.liabilityAccountId);
  const category = categoryById(categories, transaction.categoryId);
  const sign = category?.type === "income" ? "+" : "−";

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
          <FormDialog
            title={`Edit ${transaction.description}`}
            trigger={
              <Button variant="ghost" size="sm">
                Edit
              </Button>
            }
            save={(form, submit) =>
              submit(transactionUpdateSchema, transactionFields(form), (json) =>
                getApiClient().api.v1.transactions[":id"].$patch({ param, json }),
              )
            }
          >
            <TransactionFields
              transaction={transaction}
              collections={collections}
              categories={categories}
              today={today}
            />
          </FormDialog>
          <DeleteButton
            what="transaction"
            confirmation={`Delete "${transaction.description}" from ${formatCalendarDate(transaction.date)}?`}
            disabled={pending}
            onConfirm={() => run(() => getApiClient().api.v1.transactions[":id"].$delete({ param }))}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}
