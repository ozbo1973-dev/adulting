import { getBudget, getPreferences, listTransfers } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import { transferFilterSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { TransferFilters, TransferList } from "@/components/finance/transfer-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/** The filters in the URL. With no `month` the page shows this month; an empty one shows every month. */
function filtersFrom(params: SearchParams, thisMonth: string) {
  const given = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""),
  );
  if (params.month === undefined) given.month = thisMonth;
  return transferFilterSchema.safeParse(given);
}

export default async function TransfersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const db = getDb();
  const { timeZone } = await getPreferences(db, user.id);
  const today = calendarDateIn(timeZone ?? "UTC");
  const filters = filtersFrom(await searchParams, monthOf(today));
  if (!filters.success) notFound();
  const [transfers, budget] = await Promise.all([listTransfers(db, user.id, filters.data), getBudget(db, user.id)]);

  return (
    <PageContent>
      <PageHeader
        title="Transfers"
        actions={
          <>
            <Link href="/finance/transactions" className="text-sm underline-offset-4 hover:underline">
              Transactions
            </Link>
            <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
              Budget
            </Link>
          </>
        }
      />
      <p className="text-sm text-muted-foreground">
        Record money moved from a checking, savings or cash account to another of your accounts, such as savings, a
        loan or an investment. Transfers are never income or expenses, and balances still come from the balances you
        enter.
      </p>
      <TransferFilters filters={filters.data} collections={budget.collections} />
      <TransferList transfers={transfers} collections={budget.collections} today={today} />
    </PageContent>
  );
}
