import { getBudget } from "@adulting/api";
import Link from "next/link";
import { BudgetStructure } from "@/components/finance/budget-structure";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function AccountsPage() {
  const { user } = await requireSession();
  const budget = await getBudget(getDb(), user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Collections and accounts</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        Group your accounts into collections, such as &ldquo;Personal&rdquo; or &ldquo;Rental property&rdquo;. Every
        account belongs to one collection.
      </p>
      <BudgetStructure budget={budget} />
    </main>
  );
}
