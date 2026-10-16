import { getPreferences, listBudgetMonths, listCategories } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StartFirstMonth } from "@/components/finance/budget-month-plan";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** Opens this month's plan, or the latest month's; with no months yet, offers to start the first. */
export default async function BudgetPage() {
  const { user } = await requireSession();
  const db = getDb();
  const months = (await listBudgetMonths(db, user.id)).map(({ month }) => month);
  const { timeZone } = await getPreferences(db, user.id);
  const thisMonth = monthOf(calendarDateIn(timeZone ?? "UTC"));
  if (months.length > 0) redirect(`/finance/budget/${months.includes(thisMonth) ? thisMonth : months.at(-1)}`);
  const categories = await listCategories(db, user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Budget</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        {categories.length === 0 ? (
          <>
            Start by{" "}
            <Link href="/finance/categories" className="underline underline-offset-4">
              adding your income and expense categories
            </Link>
            , then start your first month and plan an amount for each.
          </>
        ) : (
          <>
            Your first month plans for all {categories.length} of your{" "}
            <Link href="/finance/categories" className="underline underline-offset-4">
              categories
            </Link>
            . Each month after starts as a copy of the latest one.
          </>
        )}
      </p>
      <StartFirstMonth thisMonth={thisMonth} />
    </main>
  );
}
