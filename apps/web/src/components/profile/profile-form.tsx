"use client";

import type { Profile } from "@adulting/api";
import { NAME_MAX_LENGTH, profileUpdateSchema } from "@adulting/validation";
import { Field } from "@/components/auth/form-parts";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

export function ProfileForm({ profile }: { profile: Profile }) {
  const { submit, error, pending, saved } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { name: new FormData(event.currentTarget).get("name") };
    await submit(profileUpdateSchema, input, (json) => getApiClient().api.v1.me.$patch({ json }));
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
