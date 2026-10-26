"use client";

import type { Reminder } from "@adulting/api";
import { FormMessage } from "@/components/auth/form-parts";
import { useApiAction } from "@/components/finance/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/** When a Reminder was sent, e.g. "Oct 21, 9:40 AM", in the user's time zone so the server and browser agree. */
const sentFormat: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

/** The user's Reminders, the latest first, each marked read or unread in place; `timeZone` is the user's. */
export function ReminderInbox({ reminders, timeZone }: { reminders: Reminder[]; timeZone: string | null }) {
  const { run, error, pending } = useApiAction();
  const unread = reminders.filter((reminder) => !reminder.read).length;
  const format = new Intl.DateTimeFormat("en-US", { ...sentFormat, timeZone: timeZone ?? "UTC" });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{unread === 0 ? "All read." : `${unread} unread`}</p>
        {unread > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void run(() => getApiClient().api.v1.reminders["read-all"].$post())}
          >
            Mark all read
          </Button>
        )}
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <ul aria-label="Reminders" className="flex flex-col divide-y rounded-lg border bg-card text-card-foreground">
        {reminders.map((reminder) => (
          <ReminderRow key={reminder.id} reminder={reminder} sentAt={format.format(new Date(reminder.sentAt))} />
        ))}
      </ul>
    </div>
  );
}

/** The latest of the user's unread Reminders, as the dashboard shows them, each marked read in place. */
export function UnreadReminders({ reminders, timeZone }: { reminders: Reminder[]; timeZone: string | null }) {
  const format = new Intl.DateTimeFormat("en-US", { ...sentFormat, timeZone: timeZone ?? "UTC" });

  return (
    <ul aria-label="Unread reminders" className="flex flex-col divide-y rounded-lg border bg-card text-card-foreground">
      {reminders.map((reminder) => (
        <ReminderRow key={reminder.id} reminder={reminder} sentAt={format.format(new Date(reminder.sentAt))} />
      ))}
    </ul>
  );
}

function ReminderRow({ reminder, sentAt }: { reminder: Reminder; sentAt: string }) {
  const { run, error, pending } = useApiAction();
  const setRead = (read: boolean) =>
    run(() => getApiClient().api.v1.reminders[":id"].$patch({ param: { id: reminder.id }, json: { read } }));

  return (
    <li aria-label={reminder.title} className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className={cn(reminder.read ? "font-normal" : "font-semibold")}>{reminder.title}</span>
            {!reminder.read && <span className="text-sm font-medium text-primary">Unread</span>}
          </div>
          <span className="text-sm">{reminder.body}</span>
          <span className="text-xs text-muted-foreground">Sent {sentAt}</span>
        </div>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setRead(!reminder.read)}>
          {reminder.read ? "Mark unread" : "Mark read"}
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}
