import {
  accountKind,
  accountTypeLabel,
  addMonths,
  changeLabel,
  formatCalendarDate,
  formatCents,
  formatMonth,
  lastDayOf,
  type AccountKind,
  type NetWorth,
  type NetWorthLine,
} from "@adulting/shared";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { AccountWebsite } from "./account-website";
import { BaselineMark, BaselineNote } from "./baseline-mark";
import { withCollection } from "./collection-href";

/** The net worth page for the end of `month`, for the whole Budget or, given `collectionId`, one Collection. */
export function netWorthHref(month: string, collectionId?: string) {
  return withCollection(`/finance/net-worth?month=${month}`, collectionId);
}

/** A change's colour: good news (an asset up, debt paid down) or bad. */
function tone(kind: AccountKind, changeCents: number) {
  if (changeCents === 0) return "text-muted-foreground";
  const better = kind === "liability" ? changeCents < 0 : changeCents > 0;
  return better ? "text-success" : "text-destructive";
}

/** A change in a balance of `kind`, coloured as good or bad news. */
export function Change({ kind, changeCents }: { kind: AccountKind; changeCents: number }) {
  return <span className={cn("text-xs tabular-nums", tone(kind, changeCents))}>{changeLabel(kind, changeCents)}</span>;
}

function Total({ label, cents, kind, changeCents }: { label: string; cents: number; kind: AccountKind; changeCents: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="font-medium">{label}</dt>
      <dd className="flex flex-col items-end">
        <span className="font-semibold tabular-nums">{formatCents(cents)}</span>
        <Change kind={kind} changeCents={changeCents} />
      </dd>
    </div>
  );
}

/** Each Account's Website by its id; an Account without one maps to null or isn't there. */
export type AccountWebsites = ReadonlyMap<string, string | null>;

function AccountRow({ line, website }: { line: NetWorthLine; website: string | null }) {
  return (
    <TableRow>
      <TableCell>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Link href={`/finance/accounts/${line.id}`} className="font-medium underline-offset-4 hover:underline">
            {line.name}
          </Link>
          <AccountWebsite website={website} />
        </div>
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {accountTypeLabel(line.type)}
          {line.date && ` · as of ${formatCalendarDate(line.date)}`}
          {line.baseline && <BaselineMark />}
        </span>
      </TableCell>
      {line.balanceCents === null || line.changeCents === null ? (
        <TableCell colSpan={2} className="text-right">
          <Link href={`/finance/accounts/${line.id}`} className="text-sm underline underline-offset-4">
            Add a snapshot for {line.name}
          </Link>
        </TableCell>
      ) : (
        <>
          <TableCell className="text-right tabular-nums">{formatCents(line.balanceCents)}</TableCell>
          <TableCell className="text-right">
            <span className="flex items-center justify-end gap-1">
              <Change kind={accountKind(line.type)} changeCents={line.changeCents} />
              {line.sinceBaseline && <BaselineMark />}
            </span>
          </TableCell>
        </>
      )}
    </TableRow>
  );
}

function Breakdown({
  id,
  title,
  lines,
  websites,
}: {
  id: string;
  title: string;
  lines: NetWorthLine[];
  websites: AccountWebsites;
}) {
  return (
    <section aria-labelledby={id}>
      <Card>
        <CardHeader>
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
        </CardHeader>
        <CardContent>
          {lines.length === 0 ? (
            <EmptyState>None here.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((line) => (
                  <AccountRow key={line.id} line={line} website={websites.get(line.id) ?? null} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

/**
 * Assets, debt and estimated net worth at the end of `month`, each Account's balance, and how each moved
 * since the end of the month before; debt going down reads as paid down. Accounts with no balance yet are
 * named, with a prompt to add one. Each Account's Website, from `websites`, is beside its name, to read its balance off.
 */
export function NetWorthView({
  month,
  collectionId,
  netWorth,
  websites,
}: {
  month: string;
  collectionId?: string;
  netWorth: NetWorth;
  websites: AccountWebsites;
}) {
  const previous = addMonths(month, -1);
  const next = addMonths(month, 1);
  const end = formatCalendarDate(lastDayOf(month));
  const debt = netWorth.accounts.filter((line) => accountKind(line.type) === "liability");
  const assets = netWorth.accounts.filter((line) => accountKind(line.type) !== "liability");

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Month" className="flex items-center justify-between gap-4">
        <Link href={netWorthHref(previous, collectionId)} className="text-sm underline-offset-4 hover:underline">
          ← {formatMonth(previous)}
        </Link>
        <span className="font-medium">{formatMonth(month)}</span>
        <Link href={netWorthHref(next, collectionId)} className="text-sm underline-offset-4 hover:underline">
          {formatMonth(next)} →
        </Link>
      </nav>
      <section aria-labelledby="net-worth-totals">
        <Card>
          <CardHeader>
            <h2 id="net-worth-totals" className="text-lg font-semibold">
              Totals on {end}
            </h2>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <dl className="flex flex-col divide-y text-sm">
              <Total label="Assets" cents={netWorth.assetsCents} kind="asset" changeCents={netWorth.change.assetsCents} />
              <Total label="Debt" cents={netWorth.debtCents} kind="liability" changeCents={netWorth.change.debtCents} />
              <Total
                label="Estimated net worth"
                cents={netWorth.netWorthCents}
                kind="asset"
                changeCents={netWorth.change.netWorthCents}
              />
            </dl>
            <p className="text-xs text-muted-foreground">
              Each balance is the account&rsquo;s latest snapshot on or before {end}; changes are since{" "}
              {formatCalendarDate(lastDayOf(previous))}. An account with no new snapshot carries its last one forward,
              unchanged, and one first recorded this month changes from its first snapshot.
            </p>
            {netWorth.accounts.some((line) => line.baseline || line.sinceBaseline) && <BaselineNote />}
          </CardContent>
        </Card>
      </section>
      {netWorth.accounts.length === 0 ? (
        <EmptyState>
          There are no accounts here yet.{" "}
          <Link href="/finance/accounts" className="underline underline-offset-4">
            Add an account
          </Link>
        </EmptyState>
      ) : (
        <>
          <Breakdown id="net-worth-assets" title="Assets" lines={assets} websites={websites} />
          <Breakdown id="net-worth-debt" title="Debt" lines={debt} websites={websites} />
        </>
      )}
    </div>
  );
}
