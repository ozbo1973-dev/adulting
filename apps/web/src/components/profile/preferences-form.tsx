"use client";

import { preferencesUpdateSchema, type Preferences } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { browserTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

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
    const parsed = preferencesUpdateSchema.safeParse({ timeZone: form.get("timeZone") });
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
      <select
        id="timeZone"
        name="timeZone"
        value={selected}
        disabled={!inBrowser}
        onChange={(event) => setChosen(event.target.value)}
        className={cn(
          "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none md:text-sm dark:bg-input/30",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone.replaceAll("_", " ")}
          </option>
        ))}
      </select>
      <p className="text-sm text-muted-foreground">Reminders and due dates follow this time zone.</p>
    </div>
  );
}
