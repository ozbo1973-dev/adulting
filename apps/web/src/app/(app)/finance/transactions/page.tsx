import { getBudget, getPreferences, listCategories, listTransactions } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import { transactionFilterSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { TransactionFilters, TransactionList } from "@/components/finance/transaction-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/** The filters in the URL. With no `month` the page shows this month; an empty one shows every month. */
function filtersFrom(params: SearchParams, thisMonth: string) {
  const given = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""),
  );
  if (params.month === undefined) given.month = thisMonth;
  return transactionFilterSchema.safeParse(given);
}

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const db = getDb();
  const { timeZone } = await getPreferences(db, user.id);
  const today = calendarDateIn(timeZone ?? "UTC");
  const filters = filtersFrom(await searchParams, monthOf(today));
  if (!filters.success) notFound();
  const [transactions, budget, categories] = await Promise.all([
    listTransactions(db, user.id, filters.data),
    getBudget(db, user.id),
    listCategories(db, user.id),
  ]);

  return (
    <PageContent width="wide">
      <PageHeader
        title="Transactions"
        actions={
          <>
            <Link href="/finance/transfers" className="text-sm underline-offset-4 hover:underline">
              Transfers
            </Link>
            <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
              Budget
            </Link>
          </>
        }
      />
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
