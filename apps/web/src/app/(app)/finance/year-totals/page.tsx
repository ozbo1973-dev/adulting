import { effectivePreferences, getBaselineRun, getYearTotals, isFailure, listBudgetMonths } from "@adulting/api";
import { yearLabel } from "@adulting/shared";
import { yearTotalsViewSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { BaselinePrompt } from "@/components/finance/baseline-prompt";
import { baselinePrompt, editBaselineLabel } from "@/components/finance/baseline-text";
import { YearTotalsView, type YearOption } from "@/components/finance/year-totals-view";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/**
 * One year's totals, `?year=` (this year without one, or the latest year with Budget Months). Its Baselines' years
 * are listed before the Budget's, and can be viewed once the Budget has started.
 */
export default async function YearTotalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, caller } = await requireSession();
  const db = getDb();
  const { year } = await searchParams;
  const { today, baselinePromptDismissed } = await effectivePreferences(db, user.id);
  const months = (await listBudgetMonths(db, caller.householdId)).map(({ month }) => month);
  const baselineRun = await getBaselineRun(db, caller.householdId);
  // Months come oldest first, so their years do too.
  const budgetYears = [...new Set(months.map((month) => month.slice(0, 4)))].map((each): YearOption => ({
    year: each,
    label: yearLabel(
      each,
      months.filter((month) => month.startsWith(`${each}-`)),
    ),
    baseline: false,
  }));
  const thisYear = today.slice(0, 4);
  const fallback = budgetYears.some((each) => each.year === thisYear) ? thisYear : budgetYears.at(-1)?.year;
  const years = [
    ...baselineRun.map(({ year: each }): YearOption => ({ year: each, label: `${each} (Baseline)`, baseline: true })),
    ...budgetYears,
  ];
  const firstBudgetYear = budgetYears[0]?.year;
  const prompt =
    firstBudgetYear !== undefined && !baselinePromptDismissed ? baselinePrompt(baselineRun, firstBudgetYear) : null;

  let content;
  if (fallback === undefined) {
    content = (
      <EmptyState>
        Year totals start with your first budget month.{" "}
        <Link href="/finance/budget" className="underline underline-offset-4">
          Start your budget
        </Link>
      </EmptyState>
    );
  } else {
    const view = yearTotalsViewSchema.safeParse({ year: year || fallback });
    if (!view.success) notFound();
    const totals = await getYearTotals(db, caller.householdId, view.data);
    if (isFailure(totals)) notFound();
    content = <YearTotalsView totals={totals} years={years} />;
  }

  return (
    <PageContent width="wide">
      <PageHeader
        title="Year totals"
        actions={
          <>
            <Link href="/finance/baseline" className="text-sm underline-offset-4 hover:underline">
              {baselineRun.length > 0 ? editBaselineLabel(baselineRun) : "Baseline"}
            </Link>
          </>
        }
      />
      {prompt && <BaselinePrompt text={prompt} />}
      {content}
    </PageContent>
  );
}
