import { callerFor, getDashboard, getPreferences, isAdministrator, supportAccessNoticeFor, type AuthSession } from "@adulting/api";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell/app-shell";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { HealthStatus } from "@/components/health-status";
import { Homepage } from "@/components/home/homepage";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { getDb } from "@/server/db";
import { ADMIN_AREA, getSession, viewingAs } from "@/server/session";

/** The public homepage for visitors, and the dashboard once signed in. */
export default async function Home() {
  const session = await getSession();
  if (!session) return <Homepage />;
  // An Administrator has no Household, so no dashboard: signing in, they land here and go on to the admin area.
  if (isAdministrator(session.user)) redirect(ADMIN_AREA);
  return <Dashboard session={session} />;
}

/** The signed-in landing page: what needs attention across the user's finances, Vehicles and Appointments. */
async function Dashboard({ session }: { session: AuthSession }) {
  const { user } = session;
  // The saved time zone, null until there is one, so DefaultTimeZone can save the browser's; the dashboard's is UTC by then.
  const caller = await callerFor(getDb(), user);
  const [dashboard, { timeZone }, supportAccessNotice] = await Promise.all([
    getDashboard(getDb(), caller),
    getPreferences(getDb(), user.id),
    supportAccessNoticeFor(getDb(), session),
  ]);

  return (
    <AppShell unreadReminders={dashboard.reminders.unreadCount} viewingAs={viewingAs(session)} supportAccessNotice={supportAccessNotice}>
      <PageContent width="wide">
        <PageHeader title="Dashboard" />
        {/* While viewing, the browser's time zone is the Administrator's, not the user's. */}
        {!viewingAs(session) && <DefaultTimeZone timeZone={timeZone} />}
        <p className="text-lg font-semibold">Welcome, {user.name}</p>
        <DashboardView dashboard={dashboard} />
        <HealthStatus />
      </PageContent>
    </AppShell>
  );
}
