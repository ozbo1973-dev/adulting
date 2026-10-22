import { getPreferences, listAppointments, listMaintenanceItems, listVehicles } from "@adulting/api";
import { DEFAULT_APPOINTMENT_REMINDER_MINUTES, calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { linkGroups, scheduledAppointment } from "@/components/appointments/appointment-text";
import { AppointmentList, NewAppointmentForm } from "@/components/appointments/appointments";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const { user } = await requireSession();
  const { schedule } = await searchParams;
  const db = getDb();
  const [{ timeZone, appointmentReminderMinutes }, upcoming, past, vehicles, items] = await Promise.all([
    getPreferences(db, user.id),
    listAppointments(db, user.id, { when: "upcoming" }),
    listAppointments(db, user.id, { when: "past" }),
    listVehicles(db, user.id, { archived: false }),
    listMaintenanceItems(db, user.id, {}),
  ]);
  // Active Vehicles only: an archived one has nothing due to book.
  const links = linkGroups(vehicles, items);
  const today = calendarDateIn(timeZone ?? "UTC");
  // "Schedule" on a Maintenance Item of an active Vehicle starts the form for it.
  const toSchedule = items.find((item) => item.id === schedule && vehicles.some(({ id }) => id === item.vehicleId));
  const draft = toSchedule && scheduledAppointment(toSchedule, today);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Appointments</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        Times are in your time zone. Download an appointment as an .ics file to add it to Google Calendar, Outlook
        or another calendar; it&apos;s a copy, so later changes here don&apos;t reach it.
      </p>
      <section aria-labelledby="upcoming" className="flex flex-col gap-3">
        <h2 id="upcoming" className="text-lg font-semibold">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">No upcoming appointments. Add one below.</p>
        ) : (
          <AppointmentList label="Upcoming appointments" appointments={upcoming} links={links} userTimeZone={timeZone} />
        )}
      </section>
      <NewAppointmentForm
        links={links}
        today={today}
        defaultReminderMinutes={appointmentReminderMinutes ?? DEFAULT_APPOINTMENT_REMINDER_MINUTES}
        draft={draft}
      />
      {past.length > 0 && (
        <section aria-labelledby="past" className="flex flex-col gap-3">
          <h2 id="past" className="text-lg font-semibold">
            Past
          </h2>
          <AppointmentList label="Past appointments" appointments={past} links={links} userTimeZone={timeZone} />
        </section>
      )}
    </main>
  );
}
