import { getBaseline, getPreferences, getYearTotals, isFailure, listBudgetMonths } from "@adulting/api";
import { calendarDateIn, yearLabel } from "@adulting/shared";
import { yearTotalsViewSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BaselinePrompt } from "@/components/finance/baseline-prompt";
import { YearTotalsView, type YearOption } from "@/components/finance/year-totals-view";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/** One year's totals, `?year=` (this year without one, or the latest year with Budget Months). */
export default async function YearTotalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const db = getDb();
  const { year } = await searchParams;
  const { timeZone, baselinePromptDismissed } = await getPreferences(db, user.id);
  const months = (await listBudgetMonths(db, user.id)).map(({ month }) => month);
  const baseline = await getBaseline(db, user.id);
  // Months come oldest first, so their years do too.
  const years = [...new Set(months.map((month) => month.slice(0, 4)))].map((each): YearOption => ({
    year: each,
    label: yearLabel(each, months.filter((month) => month.startsWith(`${each}-`))),
  }));
  const thisYear = calendarDateIn(timeZone ?? "UTC").slice(0, 4);
  const fallback = years.some((each) => each.year === thisYear) ? thisYear : years.at(-1)?.year;

  let content;
  if (fallback === undefined) {
    content = (
      <p className="text-sm">
        Year totals start with your first budget month.{" "}
        <Link href="/finance/budget" className="underline underline-offset-4">
          Start your budget
        </Link>
      </p>
    );
  } else {
    const view = yearTotalsViewSchema.safeParse({ year: year || fallback });
    if (!view.success) notFound();
    const totals = await getYearTotals(db, user.id, view.data);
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
              {baseline ? "Edit your Baseline" : "Baseline"}
            </Link>
            <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
              Budget
            </Link>
          </>
        }
      />
      {fallback !== undefined && !baseline && baselinePromptDismissed !== true && <BaselinePrompt />}
      {content}
    </PageContent>
  );
}
