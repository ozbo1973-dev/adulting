import { getBudget, getPreferences, listDueDates, listUpcomingDueDates } from "@adulting/api";
import { calendarDateIn, formatCalendarDate, formatCents } from "@adulting/shared";
import Link from "next/link";
import { DueDateList } from "@/components/finance/due-date-list";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function DueDatesPage() {
  const { user } = await requireSession();
  const db = getDb();
  const [{ timeZone }, dueDates, upcoming, budget] = await Promise.all([
    getPreferences(db, user.id),
    listDueDates(db, user.id),
    listUpcomingDueDates(db, user.id),
    getBudget(db, user.id),
  ]);
  const today = calendarDateIn(timeZone ?? "UTC");

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Due dates</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/finance/transactions" className="text-sm underline-offset-4 hover:underline">
            Transactions
          </Link>
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        Add bills, tax payments and other dates to be reminded of. Each time one falls due you get one reminder, in the
        app and by email, the days you choose before it. A due date never records a transaction: record the payment
        when you make it.
      </p>
      <section className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-card-foreground">
        <h2 className="text-lg font-semibold">Next 60 days</h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing due in the next 60 days.</p>
        ) : (
          <ul aria-label="Upcoming due dates" className="flex flex-col divide-y">
            {upcoming.map((occurrence) => (
              <li
                key={`${occurrence.dueDateId}-${occurrence.date}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm"
              >
                <span>
                  <span className="font-medium">{occurrence.title}</span>
                  {occurrence.account && <span className="text-muted-foreground"> · {occurrence.account.name}</span>}
                </span>
                <span className="flex gap-3 tabular-nums">
                  {occurrence.amountCents !== null && <span>{formatCents(occurrence.amountCents)}</span>}
                  <span className="text-muted-foreground">{formatCalendarDate(occurrence.date)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <DueDateList dueDates={dueDates} collections={budget.collections} today={today} />
    </main>
  );
}
