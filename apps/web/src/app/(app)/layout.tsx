import { supportAccessNoticeFor, unreadReminderCount } from "@adulting/api";
import { AppShell } from "@/components/app-shell/app-shell";
import { getDb } from "@/server/db";
import { requireSession, viewingAs } from "@/server/session";

/** Every signed-in page but the dashboard (which is `/`, the homepage when signed out) renders in the AppShell. */
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const [unreadReminders, supportAccessNotice] = await Promise.all([
    unreadReminderCount(getDb(), session.user.id),
    supportAccessNoticeFor(getDb(), session),
  ]);
  return (
    <AppShell
      unreadReminders={unreadReminders}
      viewingAs={viewingAs(session)}
      supportAccessNotice={supportAccessNotice}
    >
      {children}
    </AppShell>
  );
}
