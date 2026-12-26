import { effectivePreferences, getBaselineRun, getBudget, listBudgetMonths } from "@adulting/api";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BaselineForm } from "@/components/finance/baseline-form";
import { BaselineMark, BaselineNote } from "@/components/finance/baseline-mark";
import { baselineCovers } from "@/components/finance/baseline-text";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** Adds, edits or removes the user's Baselines: up to 3 consecutive years before their budget, saved as one run. Optional: the budget works without them. */
export default async function BaselinePage() {
  const { user, caller } = await requireSession();
  const db = getDb();
  const [baselineRun, budget, months, { today }] = await Promise.all([
    getBaselineRun(db, caller.householdId),
    getBudget(db, caller.householdId),
    listBudgetMonths(db, caller.householdId),
    effectivePreferences(db, user.id),
  ]);
  // The newest Baseline can be for the year before the first Budget Month, or before this year with none yet.
  const firstYear = Number((months[0]?.month ?? today).slice(0, 4));

  return (
    <PageContent>
      <PageHeader title="Baseline" />
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Optional. Enter up to 3 years before you started your budget, as Baselines: for each year, each
          account&rsquo;s balance on Dec 31 and that year&rsquo;s income and expenses. Your first budget year is
          compared with the year just before it, and each Baseline year with the one before. You can change or remove
          them later.
        </p>
        {baselineRun.length > 0 ? (
          <p className="flex flex-wrap items-center gap-2">
            {baselineCovers(baselineRun)} <BaselineMark />
          </p>
        ) : (
          <p>
            <Link
              href={months.length > 0 ? "/finance/year-totals" : "/finance/budget"}
              className="underline underline-offset-4"
            >
              Skip for now
            </Link>
          </p>
        )}
        <BaselineNote />
      </div>
      {/* Keyed by the saved run, so the grid starts again from what was saved once a save or removal refreshes the page. */}
      <BaselineForm
        key={JSON.stringify(baselineRun)}
        run={baselineRun}
        accounts={budget.collections.flatMap((collection) => collection.accounts)}
        newestAllowed={firstYear - 1}
      />
    </PageContent>
  );
}
