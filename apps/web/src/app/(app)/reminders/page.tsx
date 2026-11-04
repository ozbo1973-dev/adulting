import { effectivePreferences, listReminders } from "@adulting/api";
import Link from "next/link";
import { PageContent } from "@/components/app-shell/page-content";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/app-shell/page-header";
import { ReminderInbox } from "@/components/reminders/reminder-inbox";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function RemindersPage() {
  const { user } = await requireSession();
  const db = getDb();
  const [{ timeZone }, reminders] = await Promise.all([effectivePreferences(db, user.id), listReminders(db, user.id)]);

  return (
    <PageContent>
      <PageHeader title="Reminders" />
      <p className="text-sm text-muted-foreground">
        Reminders of your upcoming appointments, sent when you chose on each one; they can arrive up to about 15
        minutes late. Choose your default reminders in{" "}
        <Link href="/settings" className="underline underline-offset-4">
          Settings
        </Link>
        .
      </p>
      {reminders.length === 0 ? (
        <EmptyState>No reminders yet.</EmptyState>
      ) : (
        <ReminderInbox reminders={reminders} timeZone={timeZone} />
      )}
    </PageContent>
  );
}
