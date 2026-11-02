import { getBudget, getNetWorth, getPreferences } from "@adulting/api";
import { monthIn } from "@adulting/shared";
import { netWorthViewSchema } from "@adulting/validation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { CollectionPicker } from "@/components/finance/collection-picker";
import { NetWorthView, netWorthHref } from "@/components/finance/net-worth-view";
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
    month: month || monthIn(timeZone),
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
    <PageContent width="wide">
      <PageHeader
        title="Net worth"
        actions={
          <>
            <Link href="/finance/accounts" className="text-sm underline-offset-4 hover:underline">
              Accounts
            </Link>
          </>
        }
      />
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
    </PageContent>
  );
}
