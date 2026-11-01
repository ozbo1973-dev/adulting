import { getBudget, getNetWorth, getPreferences } from "@adulting/api";
import { calendarDateIn, monthOf } from "@adulting/shared";
import { netWorthViewSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollectionPicker } from "@/components/finance/collection-picker";
import { NetWorthView, netWorthHref } from "@/components/finance/net-worth-view";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

type SearchParams = { [key: string]: string | string[] | undefined };

/** Net worth at the end of `?month=` (this month without one), for the whole Budget or one `?collectionId=`. */
export default async function NetWorthPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const db = getDb();
  const { month, collectionId } = await searchParams;
  const { timeZone } = await getPreferences(db, user.id);
  const view = netWorthViewSchema.safeParse({
    month: month || monthOf(calendarDateIn(timeZone ?? "UTC")),
    collectionId: collectionId || undefined,
  });
  if (!view.success) notFound();
  const budget = await getBudget(db, user.id);
  if (view.data.collectionId !== undefined && !budget.collections.some(({ id }) => id === view.data.collectionId)) {
    notFound();
  }
  const netWorth = await getNetWorth(db, user.id, view.data);
  // The Budget is loaded anyway, and has each Account's Website.
  const websites = new Map(
    budget.collections.flatMap(({ accounts }) => accounts.map((account) => [account.id, account.website] as const)),
  );

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Net worth</h1>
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
        Estimated from the balances you enter for each account: what you own, less what you owe. Nothing here is
        calculated from transactions or live prices.
      </p>
      <CollectionPicker
        href={netWorthHref(view.data.month)}
        collectionId={view.data.collectionId}
        collections={budget.collections}
      />
      <NetWorthView
        month={view.data.month}
        collectionId={view.data.collectionId}
        netWorth={netWorth}
        websites={websites}
      />
    </main>
  );
}
