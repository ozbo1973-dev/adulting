import { getAccount, getPreferences } from "@adulting/api";
import { accountTypeLabel, calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountBalances } from "@/components/finance/account-balances";
import { AccountWebsite } from "@/components/finance/account-website";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const db = getDb();
  const account = await getAccount(db, user.id, (await params).id);
  if (!account) notFound();
  const { timeZone } = await getPreferences(db, user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h1 className="text-2xl font-semibold tracking-tight">{account.name}</h1>
            <AccountWebsite website={account.website} />
          </div>
          <span className="text-sm text-muted-foreground">{accountTypeLabel(account.type)}</span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/finance/accounts" className="text-sm underline-offset-4 hover:underline">
            Back to accounts
          </Link>
        </div>
      </header>
      <AccountBalances account={account} today={calendarDateIn(timeZone ?? "UTC")} />
    </main>
  );
}
