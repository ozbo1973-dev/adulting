import { effectivePreferences, getBaseline, getBudget, listBudgetMonths } from "@adulting/api";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BaselineRunPrototype } from "@/components/finance/baseline-run-prototype";
import { BaselineMark, BaselineNote } from "@/components/finance/baseline-mark";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** Adds, edits, moves or removes the user's one Baseline. Optional: the budget works without it. */
// PROTOTYPE: renders the run-of-Baselines variants; ?variant=A|B|C, ?budgeting=0 pretends no Budget Months.
export default async function BaselinePage({ searchParams }: { searchParams: Promise<{ budgeting?: string }> }) {
  const { budgeting: budgetingParam } = await searchParams;
  const { user, caller } = await requireSession();
  const db = getDb();
  const [baseline, budget, months, { today }] = await Promise.all([
    getBaseline(db, caller.householdId),
    getBudget(db, caller.householdId),
    listBudgetMonths(db, caller.householdId),
    effectivePreferences(db, user.id),
  ]);
  // A new Baseline is offered for the year before the first Budget Month, or before this year with none yet.
  const budgeting = months.length > 0 && budgetingParam !== "0";
  const firstYear = Number(((budgeting ? months[0]?.month : undefined) ?? today).slice(0, 4));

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
      <BaselineRunPrototype
        baseline={baseline}
        accounts={budget.collections.flatMap((collection) => collection.accounts)}
        newestYear={firstYear - 1}
        budgeting={budgeting}
      />
    </PageContent>
  );
}
