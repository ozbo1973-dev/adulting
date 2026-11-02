import { getInvestments, getPreferences } from "@adulting/api";
import { calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { InvestmentsView } from "@/components/finance/investments-view";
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
    <PageContent>
      <PageHeader
        title="Retirement and investments"
        actions={
          <>
            <Link href="/finance/accounts" className="text-sm underline-offset-4 hover:underline">
              Accounts
            </Link>
          </>
        }
      />
      <p className="text-sm text-muted-foreground">
        These are the balances you entered for your investment, retirement and insurance accounts, as of the dates
        you entered them. They aren&rsquo;t live market prices, and nothing here is connected to a brokerage or
        provider.
      </p>
      <InvestmentsView investments={investments} />
    </PageContent>
  );
}
