import { listCategoriesWithUse } from "@adulting/api";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { ARCHIVED_NOTE } from "@/components/finance/archived-mark";
import { CategoryList } from "@/components/finance/category-list";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function CategoriesPage() {
  const { user } = await requireSession();
  const categories = await listCategoriesWithUse(getDb(), user.id);

  return (
    <PageContent>
      <PageHeader
        title="Categories"
        actions={
          <>
            <Link href="/finance/budget" className="text-sm underline-offset-4 hover:underline">
              Back to budget
            </Link>
          </>
        }
      />
      <p className="text-sm text-muted-foreground">
        Name the kinds of income and expenses you plan for. Renaming a category changes it in every month; to drop one
        from a single month, remove it from that month&rsquo;s plan. Archive a category you no longer use.{" "}
        {ARCHIVED_NOTE} Only a category that was never given a planned amount or used for a transaction can be deleted.
      </p>
      <CategoryList categories={categories} />
    </PageContent>
  );
}
