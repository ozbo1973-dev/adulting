import { effectivePreferences, getBudget, listTransfers } from "@adulting/api";
import { monthOf } from "@adulting/shared";
import { transferFilterSchema } from "@adulting/validation";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { TransferFilters, TransferList } from "@/components/finance/transfer-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";
import { filtersFrom, type SearchParams } from "@/lib/url-filters";

export default async function TransfersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, caller } = await requireSession();
  const db = getDb();
  const { today } = await effectivePreferences(db, user.id);
  const thisMonth = monthOf(today);
  const filters = filtersFrom(transferFilterSchema, await searchParams, thisMonth);
  if (!filters.success) notFound();
  const [transfers, budget] = await Promise.all([
    listTransfers(db, caller.householdId, filters.data),
    getBudget(db, caller.householdId),
  ]);

  return (
    <PageContent>
      <PageHeader title="Transfers" />
      <p className="text-sm text-muted-foreground">
        Record money moved from a checking, savings or cash account to another of your accounts, such as savings, a loan
        or an investment. Transfers are never income or expenses, and balances still come from the balances you enter.
      </p>
      <TransferFilters filters={filters.data} thisMonth={thisMonth} collections={budget.collections} />
      <TransferList transfers={transfers} collections={budget.collections} today={today} />
    </PageContent>
  );
}
