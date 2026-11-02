import { getDashboard, type AuthSession } from "@adulting/api";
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
  const dashboard = await getDashboard(getDb(), user.id);
  const { timeZone } = dashboard;

  return (
    <AppShell unreadReminders={dashboard.reminders.unreadCount}>
      <PageContent>
        <PageHeader title="Dashboard" />
        <DefaultTimeZone timeZone={timeZone} />
        <p className="text-lg font-semibold">Welcome, {user.name}</p>
        <DashboardView dashboard={dashboard} />
        <HealthStatus />
      </PageContent>
    </AppShell>
  );
}
