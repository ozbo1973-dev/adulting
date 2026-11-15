import type { Dashboard } from "@adulting/api";
import { appointmentLinkLabel, appointmentWhen, formatCents } from "@adulting/shared";
import Link from "next/link";
import { UnreadReminders } from "@/components/reminders/reminder-inbox";
import { StaleMileagePrompt } from "@/components/vehicles/vehicle-mileage";
import { DueStatusBadge } from "@/components/due-status/due-status-badge";
import { BudgetChart } from "@/components/dashboard/budget-chart";
import { dueDateLine } from "@/components/dashboard/dashboard-text";
import { MonthEndLineChart } from "@/components/dashboard/month-end-line-chart";
import { nextDueDescription } from "@/components/vehicles/vehicle-text";
import { EmptyState } from "@/components/empty-state";
import { Card, CardAction, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const linkClass = "text-sm underline-offset-4 hover:underline";

/**
 * Lifts a link or control inside a card that `linksWholeCard` above the card's own link, so it stays clickable on its
 * own. Anything without it, such as a figure or a chart, is part of the card's link.
 */
const aboveCardLink = "relative z-10";

/** A link in a `linksWholeCard` card's text, such as its empty state's, that stays clickable on its own. */
function InCardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn(aboveCardLink, "underline underline-offset-4")}>
      {children}
    </Link>
  );
}

/**
 * A dashboard section: a titled card, with a link to where its figures come from.
 *
 * With `linksWholeCard`, a click anywhere on the card follows that link: the link stretches over the card (the
 * stretched-link pattern), so keyboard and screen-reader users still meet one link, its label, rather than a link
 * wrapped around other links. Links and controls inside the card need `aboveCardLink`, as `InCardLink` has.
 */
function Section({
  title,
  href,
  linkLabel,
  linksWholeCard = false,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  linksWholeCard?: boolean;
  children: React.ReactNode;
}) {
  const id = `dashboard-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id}>
      <Card className={cn(linksWholeCard && "relative transition-colors hover:bg-muted/40")}>
        <CardHeader>
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
          <CardAction>
            <Link
              href={href}
              className={cn(
                linkClass,
                linksWholeCard &&
                  "after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50",
              )}
            >
              {linkLabel}
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">{children}</CardContent>
      </Card>
    </section>
  );
}

function Figure({ label, cents, note }: { label: string; cents: number; note?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{formatCents(cents)}</span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

/** "+$12.00" or "−$12.00": a change in cents, signed. */
function signedCents(cents: number) {
  return cents < 0 ? `−${formatCents(-cents)}` : `+${formatCents(cents)}`;
}

function BudgetSection({ finance: { month, monthSummary } }: { finance: Dashboard["finance"] }) {
  // Until this month's Budget Month is started there's none to open, so the card goes to where it's started.
  const href = monthSummary ? `/finance/budget/${month}` : "/finance/budget";
  return (
    <Section title="Budget" href={href} linkLabel="View budget" linksWholeCard>
      {monthSummary ? (
        <>
          <Figure
            label="Saved this month"
            cents={monthSummary.savingsCents}
            note={`${formatCents(monthSummary.incomeCents)} in, ${formatCents(monthSummary.expenseCents)} out`}
          />
          <BudgetChart plan={monthSummary.plan} />
        </>
      ) : (
        <EmptyState>
          This month&rsquo;s budget isn&rsquo;t started yet.{" "}
          <InCardLink href="/finance/budget">Start it</InCardLink>{" "}
          to track this month&rsquo;s savings.
        </EmptyState>
      )}
    </Section>
  );
}

function NetWorthSection({ finance: { hasAccounts, netWorth, netWorthSeries } }: { finance: Dashboard["finance"] }) {
  return (
    <Section title="Net Worth" href="/finance/net-worth" linkLabel="View net worth" linksWholeCard>
      {!hasAccounts ? (
        <EmptyState>
          No accounts yet. <InCardLink href="/finance/accounts">Add your accounts</InCardLink> and their balances to
          see your net worth here.
        </EmptyState>
      ) : netWorth ? (
        <>
          <Figure
            label="Estimated net worth"
            cents={netWorth.netWorthCents}
            note={`${signedCents(netWorth.changeCents)} since last month`}
          />
          <MonthEndLineChart label="Net worth" series={netWorthSeries} />
        </>
      ) : (
        <EmptyState>
          No balances yet.{" "}
          <InCardLink href="/finance/accounts">Record your accounts&rsquo; balances</InCardLink>{" "}
          to see your net worth.
        </EmptyState>
      )}
    </Section>
  );
}

function InvestmentsSection({ finance: { investments, investmentsSeries } }: { finance: Dashboard["finance"] }) {
  return (
    <Section title="Investments" href="/finance/investments" linkLabel="View investments" linksWholeCard>
      {investments ? (
        <>
          <Figure
            label="Investments total"
            cents={investments.totalCents}
            note={`${signedCents(investments.changeCents)} since last month`}
          />
          <MonthEndLineChart label="Investments" series={investmentsSeries} color="var(--chart-2)" />
        </>
      ) : (
        <EmptyState>
          No investment balances yet.{" "}
          <InCardLink href="/finance/accounts">
            Record your investment, retirement and insurance accounts&rsquo; balances
          </InCardLink>{" "}
          to see them here.
        </EmptyState>
      )}
    </Section>
  );
}

function DueDatesSection({ dueDates }: { dueDates: Dashboard["dueDates"] }) {
  if (!dueDates.hasDueDates) {
    return (
      <Section title="Due dates" href="/finance/due-dates" linkLabel="Add a due date">
        <EmptyState>No due dates yet. Add bills and payments to be reminded before they&rsquo;re due.</EmptyState>
      </Section>
    );
  }
  return (
    <Section title="Due dates" href="/finance/due-dates" linkLabel="All due dates">
      {dueDates.due.length === 0 ? (
        <EmptyState>Nothing due soon or overdue.</EmptyState>
      ) : (
        <ul aria-label="Due dates due soon or overdue" className="flex flex-col gap-2">
          {dueDates.due.map((dueDate) => (
            <li key={dueDate.id} aria-label={dueDate.title} className="flex flex-col gap-0.5 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <DueStatusBadge status={dueDate.status} />
                <Link
                  href={`/finance/due-dates#due-date-${dueDate.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {dueDate.title}
                </Link>
                {dueDate.amountCents !== null && (
                  <span className="tabular-nums">{formatCents(dueDate.amountCents)}</span>
                )}
              </div>
              <span className="text-muted-foreground">{dueDateLine(dueDate)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function VehiclesSection({ vehicles, today }: { vehicles: Dashboard["vehicles"]; today: string }) {
  if (!vehicles.hasVehicles) {
    return (
      <Section title="Vehicles" href="/vehicles" linkLabel="Add a vehicle">
        <EmptyState>No vehicles yet. Add one to keep up with its maintenance and mileage.</EmptyState>
      </Section>
    );
  }
  return (
    <Section title="Vehicles" href="/vehicles" linkLabel="All vehicles">
      {vehicles.due.length === 0 ? (
        <EmptyState>Nothing due soon or overdue.</EmptyState>
      ) : (
        <ul aria-label="Vehicles with maintenance due" className="flex flex-col gap-3">
          {vehicles.due.map((vehicle) => (
            <li key={vehicle.id} aria-label={vehicle.name} className="flex flex-col gap-1">
              <Link href={`/vehicles/${vehicle.id}`} className="font-medium underline-offset-4 hover:underline">
                {vehicle.name}
              </Link>
              <ul className="flex flex-col gap-1">
                {vehicle.items.map((item) => {
                  const due = nextDueDescription(item);
                  return (
                    <li key={item.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <DueStatusBadge status={item.status} />
                      <span>{item.name}</span>
                      {due && <span className="text-muted-foreground">{due}</span>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {vehicles.staleMileage.map((stale) => (
        <StaleMileagePrompt
          key={stale.vehicleId}
          vehicleId={stale.vehicleId}
          vehicleName={stale.name}
          days={stale.days}
          today={today}
        />
      ))}
    </Section>
  );
}

function AppointmentsSection({
  appointments,
  timeZone,
}: {
  appointments: Dashboard["appointments"];
  timeZone: string;
}) {
  return (
    <Section title="Upcoming appointments" href="/appointments" linkLabel="All appointments">
      {appointments.length === 0 ? (
        <EmptyState>No upcoming appointments.</EmptyState>
      ) : (
        <ul aria-label="Upcoming appointments" className="flex flex-col divide-y">
          {appointments.map((appointment) => {
            const forWhat = appointmentLinkLabel(appointment);
            return (
              <li key={appointment.id} aria-label={appointment.title} className="flex flex-col gap-0.5 py-2">
                <span className="font-medium">{appointment.title}</span>
                <span className="text-sm">{appointmentWhen(appointment, timeZone)}</span>
                {appointment.location && <span className="text-sm text-muted-foreground">{appointment.location}</span>}
                {forWhat && <span className="text-sm text-muted-foreground">For {forWhat}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function RemindersSection({ reminders, timeZone }: { reminders: Dashboard["reminders"]; timeZone: string }) {
  const more = reminders.unreadCount - reminders.unread.length;
  return (
    <Section title="Unread reminders" href="/reminders" linkLabel="All reminders">
      {reminders.unreadCount === 0 ? (
        <EmptyState>You&rsquo;re all caught up.</EmptyState>
      ) : (
        <>
          <UnreadReminders reminders={reminders.unread} timeZone={timeZone} />
          {more > 0 && <p className="text-sm text-muted-foreground">And {more} more unread.</p>}
        </>
      )}
    </Section>
  );
}

/**
 * The signed-in landing page's sections. On wide screens, the finance cards sit in a row across the top, above two
 * columns: Due dates and Vehicles on the left, Upcoming appointments and Unread reminders on the right. On phones it's
 * one column, in that order.
 */
export function DashboardView({ dashboard }: { dashboard: Dashboard }) {
  const { timeZone } = dashboard;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <BudgetSection finance={dashboard.finance} />
        <NetWorthSection finance={dashboard.finance} />
        <InvestmentsSection finance={dashboard.finance} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <DueDatesSection dueDates={dashboard.dueDates} />
          <VehiclesSection vehicles={dashboard.vehicles} today={dashboard.today} />
        </div>
        <div className="flex flex-col gap-6">
          <AppointmentsSection appointments={dashboard.appointments} timeZone={timeZone} />
          <RemindersSection reminders={dashboard.reminders} timeZone={timeZone} />
        </div>
      </div>
    </div>
  );
}
