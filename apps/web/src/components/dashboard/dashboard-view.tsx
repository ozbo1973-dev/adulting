import type { Dashboard } from "@adulting/api";
import { appointmentLinkLabel, appointmentWhen, formatCents } from "@adulting/shared";
import Link from "next/link";
import { UnreadReminders } from "@/components/reminders/reminder-inbox";
import { StaleMileagePrompt } from "@/components/vehicles/vehicle-mileage";
import { dueStatusLabels, nextDueDescription } from "@/components/vehicles/vehicle-text";
import { cn } from "@/lib/utils";

const linkClass = "text-sm underline-offset-4 hover:underline";

/** A dashboard section: a titled card, with a link to where its figures come from. */
function Section({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  const id = `dashboard-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg border bg-card p-6 text-card-foreground">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        <Link href={href} className={linkClass}>
          {linkLabel}
        </Link>
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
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

function FinanceSection({ finance }: { finance: Dashboard["finance"] }) {
  if (!finance.hasAccounts) {
    return (
      <Section title="Finances" href="/finance/accounts" linkLabel="Set up your finances">
        <Empty>
          No finances yet. Add your accounts and their balances to see your net worth here, then plan a month in the{" "}
          <Link href="/finance/budget" className="underline underline-offset-4">
            budget
          </Link>{" "}
          to track what you save.
        </Empty>
      </Section>
    );
  }
  const { monthSummary, netWorth } = finance;
  return (
    <Section title="Finances" href="/finance/budget" linkLabel="View budget">
      <div className="grid gap-4 sm:grid-cols-2">
        {monthSummary ? (
          <Figure
            label="Saved this month"
            cents={monthSummary.savingsCents}
            note={`${formatCents(monthSummary.incomeCents)} in, ${formatCents(monthSummary.expenseCents)} out`}
          />
        ) : (
          <Empty>
            This month&rsquo;s budget isn&rsquo;t started yet.{" "}
            <Link href="/finance/budget" className="underline underline-offset-4">
              Start it
            </Link>{" "}
            to track this month&rsquo;s savings.
          </Empty>
        )}
        {netWorth ? (
          <Figure
            label="Estimated net worth"
            cents={netWorth.netWorthCents}
            note={`${signedCents(netWorth.changeCents)} since last month`}
          />
        ) : (
          <Empty>
            No balances yet.{" "}
            <Link href="/finance/accounts" className="underline underline-offset-4">
              Record your accounts&rsquo; balances
            </Link>{" "}
            to see your net worth.
          </Empty>
        )}
      </div>
    </Section>
  );
}

function VehiclesSection({ vehicles, today }: { vehicles: Dashboard["vehicles"]; today: string }) {
  if (!vehicles.hasVehicles) {
    return (
      <Section title="Vehicles" href="/vehicles" linkLabel="Add a vehicle">
        <Empty>No vehicles yet. Add one to keep up with its maintenance and mileage.</Empty>
      </Section>
    );
  }
  return (
    <Section title="Vehicles" href="/vehicles" linkLabel="All vehicles">
      {vehicles.due.length === 0 ? (
        <Empty>Nothing due soon or overdue.</Empty>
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
                      <span
                        className={cn("font-medium", item.status === "overdue" ? "text-destructive" : "text-warning-foreground dark:text-warning")}
                      >
                        {dueStatusLabels[item.status]}
                      </span>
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
  timeZone: string | null;
}) {
  return (
    <Section title="Upcoming appointments" href="/appointments" linkLabel="All appointments">
      {appointments.length === 0 ? (
        <Empty>No upcoming appointments.</Empty>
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

function RemindersSection({ reminders, timeZone }: { reminders: Dashboard["reminders"]; timeZone: string | null }) {
  const more = reminders.unreadCount - reminders.unread.length;
  return (
    <Section title="Unread reminders" href="/reminders" linkLabel="All reminders">
      {reminders.unreadCount === 0 ? (
        <Empty>You&rsquo;re all caught up.</Empty>
      ) : (
        <>
          <UnreadReminders reminders={reminders.unread} timeZone={timeZone} />
          {more > 0 && <Empty>And {more} more unread.</Empty>}
        </>
      )}
    </Section>
  );
}

/** The signed-in landing page's sections. */
export function DashboardView({ dashboard }: { dashboard: Dashboard }) {
  const { timeZone } = dashboard;
  return (
    <div className="flex flex-col gap-6">
      <FinanceSection finance={dashboard.finance} />
      <VehiclesSection vehicles={dashboard.vehicles} today={dashboard.today} />
      <AppointmentsSection appointments={dashboard.appointments} timeZone={timeZone} />
      <RemindersSection reminders={dashboard.reminders} timeZone={timeZone} />
    </div>
  );
}
