import { getBaseline, getPreferences, listBudgetMonths, listCategories } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BaselineMark } from "@/components/finance/baseline-mark";
import { StartFirstMonth } from "@/components/finance/budget-month-plan";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/**
 * Opens this month's plan, or the latest month's; with no months yet, offers an optional Baseline and then
 * to start the first month.
 */
export default async function BudgetPage() {
  const { user } = await requireSession();
  const db = getDb();
  const months = (await listBudgetMonths(db, user.id)).map(({ month }) => month);
  const { timeZone } = await getPreferences(db, user.id);
  const thisMonth = monthOf(calendarDateIn(timeZone ?? "UTC"));
  if (months.length > 0) redirect(`/finance/budget/${months.includes(thisMonth) ? thisMonth : months.at(-1)}`);
  // The first month plans for every active Category.
  const categories = await listCategories(db, user.id, { archived: false });
  const baseline = await getBaseline(db, user.id);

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
      <section aria-labelledby="baseline-step" className="flex flex-col gap-2 rounded-lg border border-dashed p-4 text-sm">
        <h2 id="baseline-step" className="font-medium">
          Optional: add a Baseline
        </h2>
        {baseline ? (
          <p className="flex flex-wrap items-center gap-2">
            Your Baseline covers {baseline.label}. <BaselineMark />
            <Link href="/finance/baseline" className="underline underline-offset-4">
              Edit your Baseline
            </Link>
          </p>
        ) : (
          <>
            <p className="text-muted-foreground">
              Enter each account&rsquo;s balance on Dec 31 of the year before you start, and that year&rsquo;s income
              and expenses, so your first year has something to compare with. Skip it and start your first month
              below; you can add one later from Year totals.
            </p>
            <p>
              <Link href="/finance/baseline" className="underline underline-offset-4">
                Add a Baseline
              </Link>
            </p>
          </>
        )}
      </section>
      <StartFirstMonth thisMonth={thisMonth} />
    </main>
  );
}
