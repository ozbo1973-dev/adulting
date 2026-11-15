import { callerFor, getDashboard, getPreferences, type AuthSession } from "@adulting/api";
import { AppShell } from "@/components/app-shell/app-shell";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { HealthStatus } from "@/components/health-status";
import { Homepage } from "@/components/home/homepage";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { getDb } from "@/server/db";
import { getSession } from "@/server/session";

/** The public homepage for visitors, and the dashboard once signed in. */
export default async function Home() {
  const session = await getSession();
  return session ? <Dashboard user={session.user} /> : <Homepage />;
}

/** The signed-in landing page: what needs attention across the user's finances, Vehicles and Appointments. */
async function Dashboard({ user }: { user: AuthSession["user"] }) {
  // The saved time zone, null until there is one, so DefaultTimeZone can save the browser's; the dashboard's is UTC by then.
  const caller = await callerFor(getDb(), user);
  const [dashboard, { timeZone }] = await Promise.all([
    getDashboard(getDb(), caller),
    getPreferences(getDb(), user.id),
  ]);

  return (
    <AppShell unreadReminders={dashboard.reminders.unreadCount}>
      <PageContent width="wide">
        <PageHeader title="Dashboard" />
        <DefaultTimeZone timeZone={timeZone} />
        <p className="text-lg font-semibold">Welcome, {user.name}</p>
        <DashboardView dashboard={dashboard} />
        <HealthStatus />
      </PageContent>
    </AppShell>
  );
}
