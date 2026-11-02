import {
  enabledCalendarProviders,
  getPreferences,
  listAppointments,
  listCalendarConnections,
  listMaintenanceItems,
  listVehicles,
} from "@adulting/api";
import { DEFAULT_APPOINTMENT_REMINDER_MINUTES, calendarDateIn } from "@adulting/shared";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { calendarOptions, linkGroups, scheduledAppointment } from "@/components/appointments/appointment-text";
import { AppointmentList, NewAppointmentForm } from "@/components/appointments/appointments";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import { requireSession } from "@/server/session";

export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const { user } = await requireSession();
  const { schedule } = await searchParams;
  const db = getDb();
  const { googleCalendarEnabled, outlookCalendarEnabled } = getServerEnv();
  const switches = { googleCalendarEnabled, outlookCalendarEnabled };
  const [{ timeZone, appointmentReminderMinutes }, upcoming, past, vehicles, items, connections] = await Promise.all([
    getPreferences(db, user.id),
    listAppointments(db, user.id, { when: "upcoming" }),
    listAppointments(db, user.id, { when: "past" }),
    listVehicles(db, user.id, { archived: false }),
    listMaintenanceItems(db, user.id, {}),
    // Asks each provider for its connected accounts' calendars, so only while some provider's are switched on.
    enabledCalendarProviders(switches).length > 0 ? listCalendarConnections(db, getAuth(), user.id, switches) : undefined,
  ]);
  const calendars = connections && calendarOptions(connections);
  const needsReconnect = [...upcoming, ...past].some((appointment) => appointment.calendar?.status === "reconnect");
  // Active Vehicles only: an archived one has nothing due to book.
  const links = linkGroups(vehicles, items);
  const today = calendarDateIn(timeZone ?? "UTC");
  // "Schedule" on a Maintenance Item of an active Vehicle starts the form for it.
  const toSchedule = items.find((item) => item.id === schedule && vehicles.some(({ id }) => id === item.vehicleId));
  const draft = toSchedule && scheduledAppointment(toSchedule, today);

  return (
    <PageContent>
      <PageHeader title="Appointments" />
      {needsReconnect && (
        <Card role="alert" className="gap-1 border-destructive py-4 text-sm">
          <CardContent className="flex flex-col gap-1 px-4">
            <span className="font-medium">A calendar needs reconnecting</span>
            <span>
              Google or Microsoft stopped accepting Adulting&apos;s access, so changes here aren&apos;t reaching your
              calendar.{" "}
              <Link href="/settings" className="underline underline-offset-4">
                Connect it again in Settings
              </Link>
              , then retry each appointment. Meanwhile, you can download an appointment as an .ics file.
            </span>
          </CardContent>
        </Card>
      )}
      <p className="text-sm text-muted-foreground">
        {calendars && calendars.options.length > 0
          ? "Times are in your time zone. Add an appointment to a calendar you've connected, and changes here update it there. Or download one as an .ics file, a copy that later changes don't reach."
          : "Times are in your time zone. Download an appointment as an .ics file to add it to Google Calendar, Outlook or another calendar; it's a copy, so later changes here don't reach it."}
      </p>
      <section aria-labelledby="upcoming" className="flex flex-col gap-3">
        <h2 id="upcoming" className="text-lg font-semibold">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <EmptyState>
            No upcoming appointments. Add one below.
          </EmptyState>
        ) : (
          <AppointmentList
            label="Upcoming appointments"
            appointments={upcoming}
            links={links}
            userTimeZone={timeZone}
            calendars={calendars}
          />
        )}
      </section>
      <NewAppointmentForm
        links={links}
        today={today}
        defaultReminderMinutes={appointmentReminderMinutes ?? DEFAULT_APPOINTMENT_REMINDER_MINUTES}
        draft={draft}
        calendars={calendars}
      />
      {past.length > 0 && (
        <section aria-labelledby="past" className="flex flex-col gap-3">
          <h2 id="past" className="text-lg font-semibold">
            Past
          </h2>
          <AppointmentList
            label="Past appointments"
            appointments={past}
            links={links}
            userTimeZone={timeZone}
            calendars={calendars}
          />
        </section>
      )}
    </PageContent>
  );
}
