import {
  getBudget,
  getBudgetMonth,
  getMonthlySummary,
  isFailure,
  listBudgetMonths,
  listCategories,
} from "@adulting/api";
import { formatMonth } from "@adulting/shared";
import { budgetMonthViewSchema, monthSchema } from "@adulting/validation";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BudgetMonthPlan } from "@/components/finance/budget-month-plan";
import { CollectionPicker } from "@/components/finance/collection-picker";
import { MonthSummary } from "@/components/finance/month-summary";
import { RemoveMonth } from "@/components/finance/remove-month";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/** A month for the whole Budget, or with `?collectionId=` for one of the user's Collections. */
export default async function BudgetMonthPage({
  params,
  searchParams,
}: {
  params: Promise<{ month: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { caller } = await requireSession();
  const month = monthSchema.safeParse((await params).month);
  const view = budgetMonthViewSchema.safeParse({ collectionId: (await searchParams).collectionId || undefined });
  if (!month.success || !view.success) notFound();
  const db = getDb();
  const budget = await getBudget(db, caller.householdId);
  const { collectionId } = view.data;
  if (collectionId !== undefined && !budget.collections.some((collection) => collection.id === collectionId))
    notFound();
  const budgetMonth = await getBudgetMonth(db, caller.householdId, month.data, view.data);
  if (!budgetMonth) notFound();
  const summary = await getMonthlySummary(db, caller.householdId, month.data, view.data);
  if (isFailure(summary)) notFound();
  const months = (await listBudgetMonths(db, caller.householdId)).map(({ month }) => month);
  const categories = await listCategories(db, caller.householdId);

  return (
    <PageContent width="wide">
      <PageHeader
        title={formatMonth(budgetMonth.month)}
        actions={<RemoveMonth month={budgetMonth.month} transactionCount={budgetMonth.transactionCount} />}
      />
      <p className="text-sm text-muted-foreground">
        This month&rsquo;s plan is its own: changing it leaves every other month as it is. Viewing one collection
        narrows the summary and actual amounts to its accounts; planned amounts are for the whole budget.
      </p>
      <CollectionPicker
        href={`/finance/budget/${budgetMonth.month}`}
        collectionId={collectionId}
        collections={budget.collections}
      />
      <MonthSummary month={budgetMonth.month} summary={summary} />
      <BudgetMonthPlan budgetMonth={budgetMonth} months={months} categories={categories} collectionId={collectionId} />
    </PageContent>
  );
}
