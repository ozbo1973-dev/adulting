import type { ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { formatMonth } from "@adulting/shared";
import { Funnel } from "lucide-react";
import { Field } from "@/components/forms/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";

/**
 * For a list whose filters live in the URL, as the Transactions' and Transfers' do. `children` are the list's own
 * filters, each a `Field` named as its filter's param. `action` is the list's page.
 *
 * The filters sit behind a **Filters** button, closed on every load. Whether they're open isn't kept anywhere. Chips
 * beside the button show the month, any search, then the `labels` the page passes in for its own filters;
 * **Clear filters** shows when they aren't at their default.
 */
export function ListFilters({
  action,
  filters,
  thisMonth,
  labels = [],
  children,
}: {
  action: string;
  /** Every filter in the URL. No `month` means every month. */
  filters: { month?: string; q?: string } & Record<string, string | undefined>;
  /** The user's current month, "YYYY-MM": the filters are at their default when it's the only one set. */
  thisMonth: string;
  /** The names of the page's own filters that are set, in the same order as their fields. */
  labels?: string[];
  children: ReactNode;
}) {
  const chips = [filters.month ? formatMonth(filters.month) : "All months"];
  if (filters.q) chips.push(`“${filters.q}”`);
  chips.push(...labels);
  const atDefault =
    filters.month === thisMonth && Object.entries(filters).every(([name, value]) => name === "month" || !value);

  // Remounted per filter set, so the panel closes after Filter and the fields show the filters in the URL.
  return (
    <Collapsible key={JSON.stringify(filters)} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="outline">
            <Funnel aria-hidden />
            Filters
          </Button>
        </CollapsibleTrigger>
        {chips.map((chip, index) => (
          // The text wraps inside the chip, so a long search can be read in full on a narrow screen. Keyed by place,
          // since two filters can share a name.
          <Badge key={index} variant="secondary" className="max-w-full font-normal whitespace-normal">
            <span className="min-w-0 wrap-anywhere">{chip}</span>
          </Badge>
        ))}
        {!atDefault && (
          <Link href={action} className="text-sm underline-offset-4 hover:underline">
            Clear filters
          </Link>
        )}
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
              <div>
                <Button type="submit" variant="outline">
                  Filter
                </Button>
              </div>
            </Form>
          </CardContent>
        </Card>
      </CollapsibleContent>
    </Collapsible>
  );
}
