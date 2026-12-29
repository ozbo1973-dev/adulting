import { effectivePreferences, getBudget, listCategories, listTransactions } from "@adulting/api";
import { monthOf } from "@adulting/shared";
import { transactionFilterSchema } from "@adulting/validation";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { TransactionFilters, TransactionList } from "@/components/finance/transaction-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";
import { filtersFrom, type SearchParams } from "@/lib/url-filters";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, caller } = await requireSession();
  const db = getDb();
  const { today } = await effectivePreferences(db, user.id);
  const thisMonth = monthOf(today);
  const filters = filtersFrom(transactionFilterSchema, await searchParams, thisMonth);
  if (!filters.success) notFound();
  const [transactions, budget, categories] = await Promise.all([
    listTransactions(db, caller.householdId, filters.data),
    getBudget(db, caller.householdId),
    listCategories(db, caller.householdId),
  ]);

  return (
    <PageContent width="wide">
      <PageHeader title="Transactions" />
      <p className="text-sm text-muted-foreground">
        Record money as it comes into or goes out of a checking, savings or cash account. Paying a card or loan is an
        expense; card purchases themselves aren&rsquo;t recorded.
      </p>
      <TransactionFilters
        filters={filters.data}
        thisMonth={thisMonth}
        collections={budget.collections}
        categories={categories}
      />
      <TransactionList
        transactions={transactions}
        collections={budget.collections}
        categories={categories}
        today={today}
      />
    </PageContent>
  );
}
