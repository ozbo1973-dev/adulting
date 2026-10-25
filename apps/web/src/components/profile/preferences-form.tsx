"use client";

import {
  DEFAULT_APPOINTMENT_REMINDER_EMAILS,
  DEFAULT_APPOINTMENT_REMINDER_MINUTES,
  DEFAULT_DUE_DATE_REMINDER_EMAILS,
  DEFAULT_DUE_SOON_WINDOW,
  DEFAULT_MAINTENANCE_REMINDER_EMAILS,
  DEFAULT_REMINDER_SEND_TIME,
} from "@adulting/shared";
import { preferencesUpdateSchema, type Preferences } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { ReminderChoices } from "@/components/reminders/reminder-choices";
import { reminderMinutesFrom } from "@/components/reminders/reminder-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { browserTimeZone } from "@/lib/time-zone";

/**
 * Every preference in one form, saved together. A new preference adds its field below and its key to
 * the form data read in `onSubmit`; the contract (`preferencesUpdateSchema`) validates them all.
 */
export function PreferencesForm({ preferences }: { preferences: Preferences }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const whole = (name: string) => {
      const text = String(form.get(name) ?? "").trim().replace(/,/g, "");
      // NaN for a figure that isn't whole, which the contract refuses.
      return /^\d+$/.test(text) ? Number(text) : Number.NaN;
    };
    const parsed = preferencesUpdateSchema.safeParse({
      timeZone: form.get("timeZone"),
      dueSoonDays: whole("dueSoonDays"),
      dueSoonMiles: whole("dueSoonMiles"),
      appointmentReminderMinutes: reminderMinutesFrom(form),
      appointmentReminderEmails: form.get("appointmentReminderEmails") === "on",
      reminderSendTime: form.get("reminderSendTime"),
      maintenanceReminderEmails: form.get("maintenanceReminderEmails") === "on",
      dueDateReminderEmails: form.get("dueDateReminderEmails") === "on",
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setPending(true);
    setError(undefined);
    setSaved(false);
    const res = await getApiClient().api.v1.preferences.$patch({ json: parsed.data });
    setPending(false);
    if (!res.ok) {
      setError("Couldn't save your preferences. Try again.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <TimeZoneField value={preferences.timeZone} />
      <DueSoonFields days={preferences.dueSoonDays} miles={preferences.dueSoonMiles} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="reminderSendTime">Send maintenance and due date reminders at</Label>
        <Input
          id="reminderSendTime"
          name="reminderSendTime"
          type="time"
          className="w-36"
          defaultValue={preferences.reminderSendTime ?? DEFAULT_REMINDER_SEND_TIME}
        />
        <p className="text-sm text-muted-foreground">
          A maintenance item reminds you once when it becomes due soon and once when it becomes overdue, at this time
          of day for its due date. By mileage, it reminds you when a new reading makes it due. A finance due date
          reminds you at this time of day, the days you chose before each time it falls due.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="maintenanceReminderEmails"
            defaultChecked={preferences.maintenanceReminderEmails ?? DEFAULT_MAINTENANCE_REMINDER_EMAILS}
            className="size-4 accent-primary"
          />
          Email maintenance reminders too
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="dueDateReminderEmails"
            defaultChecked={preferences.dueDateReminderEmails ?? DEFAULT_DUE_DATE_REMINDER_EMAILS}
            className="size-4 accent-primary"
          />
          Email due date reminders too
        </label>
      </div>
      <div className="flex flex-col gap-2">
        <ReminderChoices
          legend="Appointment reminders"
          selected={preferences.appointmentReminderMinutes ?? DEFAULT_APPOINTMENT_REMINDER_MINUTES}
        />
        <p className="text-sm text-muted-foreground">
          New appointments start with these, and each can be changed on its own. Reminders show in the app, up to
          about 15 minutes late.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="appointmentReminderEmails"
            defaultChecked={preferences.appointmentReminderEmails ?? DEFAULT_APPOINTMENT_REMINDER_EMAILS}
            className="size-4 accent-primary"
          />
          Email appointment reminders too
        </label>
        <p className="text-sm text-muted-foreground">
          Emailed to your sign-in address. One more than a day late, after an outage, shows only in the app.
        </p>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Preferences saved.</FormMessage>}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}

const subscribeToNothing = () => () => {};

function TimeZoneField({ value }: { value: string | null }) {
  // The browser's zone and Intl's zone list differ between the server and the browser, so the server
  // renders only the saved zone and the browser fills in the rest after hydration.
  const inBrowser = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [chosen, setChosen] = useState<string>();
  const selected = chosen ?? value ?? (inBrowser ? browserTimeZone() : "");
  const supported = inBrowser ? Intl.supportedValuesOf("timeZone") : [];
  // Intl's list can leave out zones it resolves to (e.g. "UTC"), so the selected one is always offered.
  const zones = supported.includes(selected) || !selected ? supported : [selected, ...supported];

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="timeZone">Time zone</Label>
      <NativeSelect
        id="timeZone"
        name="timeZone"
        value={selected}
        disabled={!inBrowser}
        onChange={(event) => setChosen(event.target.value)}
      >
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone.replaceAll("_", " ")}
          </option>
        ))}
      </NativeSelect>
      <p className="text-sm text-muted-foreground">Reminders and due dates follow this time zone.</p>
    </div>
  );
}

/** The due-soon window, showing the default until the user sets their own. */
function DueSoonFields({ days, miles }: { days: number | null; miles: number | null }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">Due soon</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="dueSoonDays">Days before the due date</Label>
          <Input
            id="dueSoonDays"
            name="dueSoonDays"
            inputMode="numeric"
            defaultValue={days ?? DEFAULT_DUE_SOON_WINDOW.days}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="dueSoonMiles">Miles before the due mileage</Label>
          <Input
            id="dueSoonMiles"
            name="dueSoonMiles"
            inputMode="numeric"
            defaultValue={miles ?? DEFAULT_DUE_SOON_WINDOW.miles}
          />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        A maintenance item shows as due soon within either of these of its next due date or mileage.
      </p>
    </fieldset>
  );
}
