import { getPreferences, unreadReminderCount } from "@adulting/api";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { HealthStatus } from "@/components/health-status";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function Dashboard() {
  const { user } = await requireSession();
  const [{ timeZone }, unreadReminders] = await Promise.all([
    getPreferences(getDb(), user.id),
    unreadReminderCount(getDb(), user.id),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Adulting</h1>
        <div className="flex items-center gap-2">
          <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
            Budget
          </Link>
          <Link href="/finance/transactions" className="text-sm underline-offset-4 hover:underline">
            Transactions
          </Link>
          <Link href="/finance/transfers" className="text-sm underline-offset-4 hover:underline">
            Transfers
          </Link>
          <Link href="/finance/due-dates" className="text-sm underline-offset-4 hover:underline">
            Due dates
          </Link>
          <Link href="/finance/accounts" className="text-sm underline-offset-4 hover:underline">
            Accounts
          </Link>
          <Link href="/finance/net-worth" className="text-sm underline-offset-4 hover:underline">
            Net worth
          </Link>
          <Link href="/finance/investments" className="text-sm underline-offset-4 hover:underline">
            Retirement and investments
          </Link>
          <Link href="/finance/year-totals" className="text-sm underline-offset-4 hover:underline">
            Year totals
          </Link>
          <Link href="/vehicles" className="text-sm underline-offset-4 hover:underline">
            Vehicles
          </Link>
          <Link href="/appointments" className="text-sm underline-offset-4 hover:underline">
            Appointments
          </Link>
          <Link href="/reminders" className="text-sm underline-offset-4 hover:underline">
            {unreadReminders === 0 ? "Reminders" : `Reminders (${unreadReminders} unread)`}
          </Link>
          <Link href="/settings" className="text-sm underline-offset-4 hover:underline">
            Settings
          </Link>
          <ThemeToggle />
          <SignOutButton />
        </div>
      </header>
      <DefaultTimeZone timeZone={timeZone} />
      <section className="flex flex-col gap-2 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Welcome, {user.name}</h2>
        <p className="text-sm text-muted-foreground">
          Nothing here yet. Your finances and vehicles will show up here.
        </p>
      </section>
      <HealthStatus />
    </main>
  );
}
