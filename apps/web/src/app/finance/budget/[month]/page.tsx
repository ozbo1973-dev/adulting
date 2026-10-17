import { getBudgetMonth, listBudgetMonths, listCategories } from "@adulting/api";
import { formatMonth } from "@adulting/shared";
import { monthSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BudgetMonthPlan } from "@/components/finance/budget-month-plan";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function BudgetMonthPage({ params }: { params: Promise<{ month: string }> }) {
  const { user } = await requireSession();
  const month = monthSchema.safeParse((await params).month);
  if (!month.success) notFound();
  const db = getDb();
  const budgetMonth = await getBudgetMonth(db, user.id, month.data);
  if (!budgetMonth) notFound();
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
        This month&rsquo;s plan is its own: changing it leaves every other month as it is.
      </p>
      <BudgetMonthPlan budgetMonth={budgetMonth} months={months} categories={categories} />
    </main>
  );
}
