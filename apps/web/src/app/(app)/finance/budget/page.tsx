import { effectivePreferences, getBaselineRun, listBudgetMonths, listCategories } from "@adulting/api";
import { monthOf, newestBaseline } from "@adulting/shared";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BaselineMark } from "@/components/finance/baseline-mark";
import { StartFirstMonth } from "@/components/finance/budget-month-plan";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/**
 * Opens this month's plan, or the latest month's; with no months yet, offers an optional Baseline and then
 * to start the first month.
 */
export default async function BudgetPage() {
  const { user, caller } = await requireSession();
  const db = getDb();
  const months = (await listBudgetMonths(db, caller.householdId)).map(({ month }) => month);
  const { today } = await effectivePreferences(db, user.id);
  const thisMonth = monthOf(today);
  if (months.length > 0) redirect(`/finance/budget/${months.includes(thisMonth) ? thisMonth : months.at(-1)}`);
  // The first month plans for every active Category.
  const categories = await listCategories(db, caller.householdId, { archived: false });
  const baseline = newestBaseline(await getBaselineRun(db, caller.householdId));

  return (
    <PageContent>
      <PageHeader title="Budget" />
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
      <section aria-labelledby="baseline-step">
        <Card className="gap-2 text-sm">
          <CardHeader>
            <h2 id="baseline-step" className="font-medium">
              Optional: add a Baseline
            </h2>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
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
          </CardContent>
        </Card>
      </section>
      <StartFirstMonth thisMonth={thisMonth} />
    </PageContent>
  );
}
