import { getBaseline, getBudget, getPreferences, listBudgetMonths } from "@adulting/api";
import { calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { BaselineForm } from "@/components/finance/baseline-form";
import { BaselineMark, BaselineNote } from "@/components/finance/baseline-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** Adds, edits, moves or removes the user's one Baseline. Optional: the budget works without it. */
export default async function BaselinePage() {
  const { user } = await requireSession();
  const db = getDb();
  const [baseline, budget, months, { timeZone }] = await Promise.all([
    getBaseline(db, user.id),
    getBudget(db, user.id),
    listBudgetMonths(db, user.id),
    getPreferences(db, user.id),
  ]);
  // A new Baseline is offered for the year before the first Budget Month, or before this year with none yet.
  const firstYear = Number((months[0]?.month ?? calendarDateIn(timeZone ?? "UTC")).slice(0, 4));

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Baseline</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/finance/year-totals" className="text-sm underline-offset-4 hover:underline">
            Year totals
          </Link>
          <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
            Budget
          </Link>
        </div>
      </header>
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Optional. Your Baseline is the year before you started your budget: each account&rsquo;s balance on Dec 31,
          and that year&rsquo;s income and expenses. Your first year&rsquo;s changes are measured from those balances
          and compared with those totals. You can change or remove it later.
        </p>
        {baseline ? (
          <p className="flex flex-wrap items-center gap-2">
            Your Baseline covers {baseline.label}. <BaselineMark />
          </p>
        ) : (
          <p>
            <Link href={months.length > 0 ? "/finance/year-totals" : "/finance/budget"} className="underline underline-offset-4">
              Skip for now
            </Link>
          </p>
        )}
        <BaselineNote />
      </div>
      <BaselineForm
        baseline={baseline}
        accounts={budget.collections.flatMap((collection) => collection.accounts)}
        defaultStartMonth={`${firstYear - 1}-01`}
      />
    </main>
  );
}
