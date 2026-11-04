import { getBudget, getPreferences, listCategories, listTransactions } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import { transactionFilterSchema } from "@adulting/validation";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { TransactionFilters, TransactionList } from "@/components/finance/transaction-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";
import { filtersFrom, type SearchParams } from "@/lib/url-filters";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const db = getDb();
  const { timeZone } = await getPreferences(db, user.id);
  const today = calendarDateIn(timeZone ?? "UTC");
  const filters = filtersFrom(transactionFilterSchema, await searchParams, monthOf(today));
  if (!filters.success) notFound();
  const [transactions, budget, categories] = await Promise.all([
    listTransactions(db, user.id, filters.data),
    getBudget(db, user.id),
    listCategories(db, user.id),
  ]);

  return (
    <PageContent width="wide">
      <PageHeader title="Transactions" />
      <p className="text-sm text-muted-foreground">
        Record money as it comes into or goes out of a checking, savings or cash account. Paying a card or loan is an
        expense; card purchases themselves aren&rsquo;t recorded.
      </p>
      <TransactionFilters filters={filters.data} collections={budget.collections} categories={categories} />
      <TransactionList
        transactions={transactions}
        collections={budget.collections}
        categories={categories}
        today={today}
      />
    </PageContent>
  );
}
