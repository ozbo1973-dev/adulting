import { getBudget } from "@adulting/api";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { BudgetStructure } from "@/components/finance/budget-structure";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function AccountsPage() {
  const { caller } = await requireSession();
  const budget = await getBudget(getDb(), caller.householdId);

  return (
    <PageContent>
      <PageHeader title="Collections and accounts" />
      <p className="text-sm text-muted-foreground">
        Group your accounts into collections, such as &ldquo;Personal&rdquo; or &ldquo;Rental property&rdquo;. Every
        account belongs to one collection.
      </p>
      <BudgetStructure budget={budget} />
    </PageContent>
  );
}
