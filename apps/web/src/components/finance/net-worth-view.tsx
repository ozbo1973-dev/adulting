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
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="flex flex-col">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Link href={`/finance/accounts/${line.id}`} className="font-medium underline-offset-4 hover:underline">
            {line.name}
          </Link>
          <AccountWebsite website={website} />
        </div>
        <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {accountTypeLabel(line.type)}
          {line.date && ` · as of ${formatCalendarDate(line.date)}`}
          {line.baseline && <BaselineMark />}
        </span>
      </div>
      {line.balanceCents === null || line.changeCents === null ? (
        <Link href={`/finance/accounts/${line.id}`} className="text-sm underline underline-offset-4">
          Add a snapshot for {line.name}
        </Link>
      ) : (
        <div className="flex flex-col items-end">
          <span className="tabular-nums">{formatCents(line.balanceCents)}</span>
          <Change kind={accountKind(line.type)} changeCents={line.changeCents} />
          {line.sinceBaseline && <BaselineMark />}
        </div>
      )}
    </li>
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
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">None here.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {lines.map((line) => (
            <AccountRow key={line.id} line={line} website={websites.get(line.id) ?? null} />
          ))}
        </ul>
      )}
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
      <section aria-labelledby="net-worth-totals" className="flex flex-col gap-2 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 id="net-worth-totals" className="text-lg font-semibold">
          Totals on {end}
        </h2>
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
      </section>
      {netWorth.accounts.length === 0 ? (
        <p className="text-sm">
          There are no accounts here yet.{" "}
          <Link href="/finance/accounts" className="underline underline-offset-4">
            Add an account
          </Link>
        </p>
      ) : (
        <>
          <Breakdown id="net-worth-assets" title="Assets" lines={assets} websites={websites} />
          <Breakdown id="net-worth-debt" title="Debt" lines={debt} websites={websites} />
        </>
      )}
    </div>
  );
}
