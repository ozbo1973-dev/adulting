import {
  effectivePreferences,
  getBudget,
  listCategories,
  listDueDates,
  listUpcomingDueDates,
  UPCOMING_DUE_DATE_DAYS,
} from "@adulting/api";
import { formatCalendarDate, formatCents } from "@adulting/shared";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { DueDateList } from "@/components/finance/due-date-list";
import { DueDatePaidButton } from "@/components/finance/due-date-paid-button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DueStatusBadge } from "@/components/due-status/due-status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function DueDatesPage() {
  const { user } = await requireSession();
  const db = getDb();
  const [{ today }, dueDates, upcoming, budget, activeCategories] = await Promise.all([
    effectivePreferences(db, user.id),
    listDueDates(db, user.id),
    listUpcomingDueDates(db, user.id),
    getBudget(db, user.id),
    listCategories(db, user.id, { archived: false }),
  ]);

  return (
    <PageContent>
      <PageHeader title="Due dates" />
      <p className="text-sm text-muted-foreground">
        Add bills, tax payments and other dates to be reminded of. Each time one falls due you get one reminder, in the
        app and by email, the days you choose before it. Mark a date paid once you&apos;ve paid it. A due date never
        records a transaction, even when marked paid: record the payment when you make it.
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
                  <TableHead>Due on</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>
                    <span className="sr-only">Paid</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcoming.map((occurrence) => (
                  <TableRow key={`${occurrence.dueDateId}-${occurrence.date}`}>
                    <TableCell className="font-medium">
                      <span className="flex flex-wrap items-center gap-2">
                        {occurrence.title}
                        {occurrence.status !== null && <DueStatusBadge status={occurrence.status} />}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{occurrence.account?.name}</TableCell>
                    <TableCell className="text-muted-foreground">{formatCalendarDate(occurrence.date)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {occurrence.amountCents !== null && formatCents(occurrence.amountCents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <DueDatePaidButton dueDateId={occurrence.dueDateId} date={occurrence.date} paid={occurrence.paid} />
                    </TableCell>
                  </TableRow>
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
        today={today}
      />
    </PageContent>
  );
}
