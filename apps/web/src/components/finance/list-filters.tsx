import type { ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * The filters of a list whose filters live in the URL, as the Transactions' and Transfers' do: a month (blank for
 * every month) and a search of descriptions, then the list's own `children`, each a `Field` named as its filter's
 * param. Filter submits them to `action`, the list's page; "This month" goes back to it unfiltered.
 */
export function ListFilters({
  action,
  filters,
  children,
}: {
  action: string;
  /** Every filter in the URL: the form remounts when any of them changes, to show them. */
  filters: { month?: string; q?: string };
  children: ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        {/* Remounted per filter set, so the fields show the filters in the URL after each navigation. */}
        <Form key={JSON.stringify(filters)} action={action} className="flex flex-col gap-3">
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
  );
}
