import { unreadReminderCount } from "@adulting/api";
import { AppShell } from "@/components/app-shell/app-shell";
import { getDb } from "@/server/db";
import { requireSession, viewingAs } from "@/server/session";

/** Every signed-in page but the dashboard (which is `/`, the homepage when signed out) renders in the AppShell. */
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  return (
    <AppShell unreadReminders={await unreadReminderCount(getDb(), session.user.id)} viewingAs={viewingAs(session)}>
      {children}
    </AppShell>
  );
}
