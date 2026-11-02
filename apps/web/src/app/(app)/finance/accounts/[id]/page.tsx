import { getAccount, getPreferences } from "@adulting/api";
import { accountTypeLabel, calendarDateIn } from "@adulting/shared";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { AccountBalances } from "@/components/finance/account-balances";
import { AccountWebsite } from "@/components/finance/account-website";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const db = getDb();
  const account = await getAccount(db, user.id, (await params).id);
  if (!account) notFound();
  const { timeZone } = await getPreferences(db, user.id);

  return (
    <PageContent>
      <PageHeader
        title={account.name}
        description={
          <span className="flex flex-wrap items-baseline gap-x-3">
            {accountTypeLabel(account.type)}
            <AccountWebsite website={account.website} />
          </span>
        }
      />
      <AccountBalances account={account} today={calendarDateIn(timeZone ?? "UTC")} />
    </PageContent>
  );
}
