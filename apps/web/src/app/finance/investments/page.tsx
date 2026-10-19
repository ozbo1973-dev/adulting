import { getInvestments, getPreferences } from "@adulting/api";
import { calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { InvestmentsView } from "@/components/finance/investments-view";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

/** The user's Investment, Retirement and Insurance Accounts, with their latest balances as of today. */
export default async function InvestmentsPage() {
  const { user } = await requireSession();
  const db = getDb();
  const { timeZone } = await getPreferences(db, user.id);
  const today = calendarDateIn(timeZone ?? "UTC");
  const investments = await getInvestments(db, user.id, { date: today });

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Retirement and investments</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/finance/accounts" className="text-sm underline-offset-4 hover:underline">
            Accounts
          </Link>
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        These are the balances you entered for your investment, retirement and insurance accounts, as of the dates
        you entered them. They aren&rsquo;t live market prices, and nothing here is connected to a brokerage or
        provider.
      </p>
      <InvestmentsView investments={investments} />
    </main>
  );
}
