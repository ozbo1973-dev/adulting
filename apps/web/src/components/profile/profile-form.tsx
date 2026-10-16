"use client";

import type { Profile } from "@adulting/api";
import { NAME_MAX_LENGTH, nameSchema } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

export function ProfileForm({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nameSchema.safeParse(new FormData(event.currentTarget).get("name"));
    if (!name.success) {
      setError(name.error.issues[0]?.message);
      return;
    }
    setPending(true);
    setError(undefined);
    setSaved(false);
    const res = await getApiClient().api.v1.me.$patch({ json: { name: name.data } });
    setPending(false);
    if (!res.ok) {
      setError("Couldn't save your profile. Try again.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label="Name" id="name" autoComplete="name" defaultValue={profile.name} maxLength={NAME_MAX_LENGTH} />
      <Field label="Email" id="email" type="email" defaultValue={profile.email} readOnly disabled />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Profile saved.</FormMessage>}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}
