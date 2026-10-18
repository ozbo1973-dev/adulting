import { getBudget, getBudgetMonth, getMonthlySummary, isFailure, listBudgetMonths, listCategories } from "@adulting/api";
import { formatMonth } from "@adulting/shared";
import { budgetMonthViewSchema, monthSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BudgetMonthPlan } from "@/components/finance/budget-month-plan";
import { CollectionPicker } from "@/components/finance/collection-picker";
import { MonthSummary } from "@/components/finance/month-summary";
import { ThemeToggle } from "@/components/theme-toggle";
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
  const { user } = await requireSession();
  const month = monthSchema.safeParse((await params).month);
  const view = budgetMonthViewSchema.safeParse({ collectionId: (await searchParams).collectionId || undefined });
  if (!month.success || !view.success) notFound();
  const db = getDb();
  const budget = await getBudget(db, user.id);
  const { collectionId } = view.data;
  if (collectionId !== undefined && !budget.collections.some((collection) => collection.id === collectionId)) notFound();
  const budgetMonth = await getBudgetMonth(db, user.id, month.data, view.data);
  if (!budgetMonth) notFound();
  const summary = await getMonthlySummary(db, user.id, month.data, view.data);
  if (isFailure(summary)) notFound();
  const months = (await listBudgetMonths(db, user.id)).map(({ month }) => month);
  const categories = await listCategories(db, user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{formatMonth(budgetMonth.month)}</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/finance/transactions" className="text-sm underline-offset-4 hover:underline">
            Transactions
          </Link>
          <Link href="/finance/transfers" className="text-sm underline-offset-4 hover:underline">
            Transfers
          </Link>
          <Link href="/finance/categories" className="text-sm underline-offset-4 hover:underline">
            Categories
          </Link>
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        This month&rsquo;s plan is its own: changing it leaves every other month as it is. Viewing one collection
        narrows the summary and actual amounts to its accounts; planned amounts are for the whole budget.
      </p>
      <CollectionPicker href={`/finance/budget/${budgetMonth.month}`} collectionId={collectionId} collections={budget.collections} />
      <MonthSummary month={budgetMonth.month} summary={summary} />
      <BudgetMonthPlan budgetMonth={budgetMonth} months={months} categories={categories} collectionId={collectionId} />
    </main>
  );
}
