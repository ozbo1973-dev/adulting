import { getPreferences, listReminders } from "@adulting/api";
import Link from "next/link";
import { ReminderInbox } from "@/components/reminders/reminder-inbox";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDb } from "@/server/db";
import { requireSession } from "@/server/session";

export default async function RemindersPage() {
  const { user } = await requireSession();
  const db = getDb();
  const [{ timeZone }, reminders] = await Promise.all([getPreferences(db, user.id), listReminders(db, user.id)]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Reminders</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">
        Reminders of your upcoming appointments, sent when you chose on each one; they can arrive up to about 15
        minutes late. Choose your default reminders in{" "}
        <Link href="/settings" className="underline underline-offset-4">
          Settings
        </Link>
        .
      </p>
      {reminders.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reminders yet.</p>
      ) : (
        <ReminderInbox reminders={reminders} timeZone={timeZone} />
      )}
    </main>
  );
}
