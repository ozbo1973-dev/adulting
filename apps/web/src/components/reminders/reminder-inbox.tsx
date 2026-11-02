"use client";

import type { Reminder } from "@adulting/api";
import { FormMessage } from "@/components/auth/form-parts";
import { useApiAction } from "@/components/finance/use-api-action";
import { DueStatusBadge } from "@/components/vehicles/due-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
      <Card className="overflow-hidden py-0">
        <ul aria-label="Reminders" className="flex flex-col divide-y">
          {reminders.map((reminder) => (
            <ReminderRow key={reminder.id} reminder={reminder} sentAt={format.format(new Date(reminder.sentAt))} />
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** The latest of the user's unread Reminders, as the dashboard shows them, each marked read in place. */
export function UnreadReminders({ reminders, timeZone }: { reminders: Reminder[]; timeZone: string | null }) {
  const format = new Intl.DateTimeFormat("en-US", { ...sentFormat, timeZone: timeZone ?? "UTC" });

  return (
    <Card className="overflow-hidden py-0">
      <ul aria-label="Unread reminders" className="flex flex-col divide-y">
        {reminders.map((reminder) => (
          <ReminderRow key={reminder.id} reminder={reminder} sentAt={format.format(new Date(reminder.sentAt))} />
        ))}
      </ul>
    </Card>
  );
}

function ReminderRow({ reminder, sentAt }: { reminder: Reminder; sentAt: string }) {
  const { run, error, pending } = useApiAction();
  const setRead = (read: boolean) =>
    run(() => getApiClient().api.v1.reminders[":id"].$patch({ param: { id: reminder.id }, json: { read } }));

  return (
    <li
      aria-label={reminder.title}
      className={cn("flex flex-col gap-2 border-l-4 p-4", reminder.read ? "border-l-transparent" : "border-l-primary bg-accent/40")}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn(reminder.read ? "font-normal" : "font-semibold")}>{reminder.title}</span>
            {reminder.dueStatus && <DueStatusBadge status={reminder.dueStatus} />}
            {!reminder.read && <Badge>Unread</Badge>}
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
