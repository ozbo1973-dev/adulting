import type { ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { Funnel } from "lucide-react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";

/**
 * For a list whose filters live in the URL, as the Transactions' and Transfers' do. `children` are the list's own
 * filters, each a `Field` named as its filter's param. `action` is the list's page.
 *
 * The filters sit behind a **Filters** button, closed on every load. Whether they're open isn't kept anywhere.
 */
export function ListFilters({
  action,
  filters,
  children,
}: {
  action: string;
  /** Every filter in the URL. */
  filters: { month?: string; q?: string };
  children: ReactNode;
}) {
  // Remounted per filter set, so the panel closes after Filter and the fields show the filters in the URL.
  return (
    <Collapsible key={JSON.stringify(filters)} className="flex flex-col gap-3">
      <div>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="outline">
            <Funnel aria-hidden />
            Filters
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <Card>
          <CardContent>
            <Form action={action} className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Month (leave blank for all)">
                  <Input name="month" type="month" defaultValue={filters.month ?? ""} />
                </Field>
                <Field label="Search descriptions">
                  <Input name="q" type="search" defaultValue={filters.q ?? ""} />
                </Field>
                {children}
              </div>
              <div className="flex items-center gap-3">
                <Button type="submit" variant="outline">
                  Filter
                </Button>
                <Link href={action} className="text-sm underline-offset-4 hover:underline">
                  This month
                </Link>
              </div>
            </Form>
          </CardContent>
        </Card>
      </CollapsibleContent>
    </Collapsible>
  );
}
