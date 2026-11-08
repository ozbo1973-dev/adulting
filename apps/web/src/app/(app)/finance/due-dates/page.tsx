import {
  effectivePreferences,
  getBudget,
  listCategories,
  listDueDates,
  listUpcomingDueDates,
  UPCOMING_DUE_DATE_DAYS,
} from "@adulting/api";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { DueDateList } from "@/components/finance/due-date-list";
import { UpcomingDueDateRow } from "@/components/finance/upcoming-due-date-row";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function DueDatesPage() {
  const { user, household } = await requireSession();
  const db = getDb();
  const [{ today }, dueDates, upcoming, budget, activeCategories] = await Promise.all([
    effectivePreferences(db, user.id),
    listDueDates(db, { userId: user.id, householdId: household.id }),
    listUpcomingDueDates(db, { userId: user.id, householdId: household.id }),
    getBudget(db, household.id),
    listCategories(db, household.id, { archived: false }),
  ]);

  return (
    <PageContent>
      <PageHeader title="Due dates" />
      <p className="text-sm text-muted-foreground">
        Add bills, tax payments and other dates to be reminded of. Each time one falls due you get one reminder, in the
        app and by email, the days you choose before it. Mark a date paid once you&apos;ve paid it: you&apos;re then offered
        its transaction, filled in from the due date, to check and save or skip. A due date never records a transaction
        itself, even with Autopay.
      </p>
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">Next {UPCOMING_DUE_DATE_DAYS} days</h2>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <EmptyState>Nothing due in the next {UPCOMING_DUE_DATE_DAYS} days.</EmptyState>
          ) : (
            <Table aria-label="Upcoming due dates">
              <TableHeader>
                <TableRow>
                  <TableHead>Due date</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Due on</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>
                    <span className="sr-only">Paid</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcoming.map((occurrence) => (
                  <UpcomingDueDateRow
                    key={`${occurrence.dueDateId}-${occurrence.date}`}
                    occurrence={occurrence}
                    today={today}
                    collections={budget.collections}
                    categories={activeCategories}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {/* Only active expense Categories can be newly set; an archived one already set stays. */}
      <DueDateList
        dueDates={dueDates}
        collections={budget.collections}
        categories={activeCategories.filter((category) => category.type === "expense")}
        transactionCategories={activeCategories}
        today={today}
      />
    </PageContent>
  );
}
