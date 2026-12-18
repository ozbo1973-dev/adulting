import { effectivePreferences, getBaselineRun, getBudget, listBudgetMonths } from "@adulting/api";
import { newestBaseline } from "@adulting/shared";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BaselineForm } from "@/components/finance/baseline-form";
import { BaselineMark, BaselineNote } from "@/components/finance/baseline-mark";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** Adds, edits, moves or removes the user's Baseline: its newest year, the one before their budget, saved as a run of one. Optional: the budget works without it. */
export default async function BaselinePage() {
  const { user, caller } = await requireSession();
  const db = getDb();
  const [baselineRun, budget, months, { today }] = await Promise.all([
    getBaselineRun(db, caller.householdId),
    getBudget(db, caller.householdId),
    listBudgetMonths(db, caller.householdId),
    effectivePreferences(db, user.id),
  ]);
  const baseline = newestBaseline(baselineRun);
  // A new Baseline is offered for the year before the first Budget Month, or before this year with none yet.
  const firstYear = Number((months[0]?.month ?? today).slice(0, 4));

  return (
    <PageContent>
      <PageHeader title="Baseline" />
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Optional. Your Baseline is the year before you started your budget: each account&rsquo;s balance on Dec 31,
          and that year&rsquo;s income and expenses. Your first year&rsquo;s changes are measured from those balances
          and compared with those totals. You can change or remove it later.
        </p>
        {baseline ? (
          <p className="flex flex-wrap items-center gap-2">
            Your Baseline covers {baseline.year}. <BaselineMark />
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
        defaultYear={String(firstYear - 1)}
      />
    </PageContent>
  );
}
