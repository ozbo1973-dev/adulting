import {
  accountTypeLabel,
  changeLabel,
  formatCalendarDate,
  formatCents,
  type InvestmentLine,
  type Investments,
} from "@adulting/shared";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { BaselineMark, BaselineNote } from "./baseline-mark";

function Change({ changeCents }: { changeCents: number }) {
  const tone = changeCents === 0 ? "text-muted-foreground" : changeCents > 0 ? "text-success" : "text-destructive";
  return <span className={cn("text-xs tabular-nums", tone)}>{changeLabel("asset", changeCents)}</span>;
}

function Total({ label, cents, changeCents }: { label: string; cents: number; changeCents: number | null }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="font-medium">{label}</dt>
      <dd className="flex flex-col items-end">
        <span className="font-semibold tabular-nums">{formatCents(cents)}</span>
        {changeCents === null ? (
          <span className="text-xs text-muted-foreground">No earlier snapshot</span>
        ) : (
          <Change changeCents={changeCents} />
        )}
      </dd>
    </div>
  );
}

function AccountRow({ line }: { line: InvestmentLine }) {
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="flex flex-col">
        <Link href={`/finance/accounts/${line.id}`} className="font-medium underline-offset-4 hover:underline">
          {line.name}
        </Link>
        {line.date && (
          <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            Entered as of {formatCalendarDate(line.date)}
            {line.baseline && <BaselineMark />}
          </span>
        )}
      </div>
      {line.balanceCents === null ? (
        <Link href={`/finance/accounts/${line.id}`} className="text-sm underline underline-offset-4">
          Add a snapshot for {line.name}
        </Link>
      ) : (
        <div className="flex flex-col items-end">
          <span className="tabular-nums">{formatCents(line.balanceCents)}</span>
          {line.changeCents === null || line.previousDate === null ? (
            <span className="text-xs text-muted-foreground">First snapshot</span>
          ) : (
            <span className="flex flex-col items-end">
              <Change changeCents={line.changeCents} />
              <span className="flex flex-wrap items-center justify-end gap-1 text-xs text-muted-foreground">
                since {formatCalendarDate(line.previousDate)}
                {line.previousBaseline && <BaselineMark />}
              </span>
            </span>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Investment, Retirement and Insurance Accounts by type, each with its latest entered balance and its change
 * from the snapshot before; totals by type and overall. Accounts with no balance yet are named, with a prompt
 * to add one.
 */
export function InvestmentsView({ investments }: { investments: Investments }) {
  const empty = investments.types.every((each) => each.accounts.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="investments-totals" className="flex flex-col gap-2 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 id="investments-totals" className="text-lg font-semibold">
          Totals
        </h2>
        <dl className="flex flex-col divide-y text-sm">
          {investments.types.map((each) => (
            <Total key={each.type} label={accountTypeLabel(each.type)} cents={each.totalCents} changeCents={each.changeCents} />
          ))}
          <Total label="Total" cents={investments.totalCents} changeCents={investments.changeCents} />
        </dl>
        <p className="text-xs text-muted-foreground">
          Each balance is the latest snapshot you entered for the account; its change is from the snapshot you
          entered before it, so accounts can change over different dates.
        </p>
        {investments.types.some((each) => each.accounts.some((line) => line.baseline || line.previousBaseline)) && (
          <BaselineNote />
        )}
      </section>
      {empty ? (
        <p className="text-sm">
          You have no investment, retirement or insurance accounts yet.{" "}
          <Link href="/finance/accounts" className="underline underline-offset-4">
            Add an account
          </Link>
        </p>
      ) : (
        investments.types.map((each) => (
          <section key={each.type} aria-labelledby={`investments-${each.type}`} className="flex flex-col gap-2">
            <h2 id={`investments-${each.type}`} className="text-lg font-semibold">
              {accountTypeLabel(each.type)}
            </h2>
            {each.accounts.length === 0 ? (
              <p className="text-sm text-muted-foreground">None here.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {each.accounts.map((line) => (
                  <AccountRow key={line.id} line={line} />
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
