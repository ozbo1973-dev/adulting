"use client";

import type { HouseholdDetails, PendingInvite } from "@adulting/api";
import { householdInviteCreateSchema } from "@adulting/validation";
import { useRef } from "react";
import { Field } from "@/components/auth/form-parts";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

const roleNames = { owner: "Owner", partner: "Partner" } as const;

/** Settings' Household section: everyone sees who's in it and who's invited; only the Owner gets the controls. */
export function HouseholdSettings({ details, timeZone }: { details: HouseholdDetails; timeZone: string | null }) {
  const isOwner = details.role === "owner";
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2" aria-label="People in your Household">
        {details.members.map((person) => (
          <li key={person.email} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
            <span>
              {person.name} <span className="text-muted-foreground">{person.email}</span>
            </span>
            <span className="text-muted-foreground">{roleNames[person.role]}</span>
          </li>
        ))}
      </ul>
      {details.invites.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Pending invites</h3>
          <ul className="flex flex-col gap-2" aria-label="Pending invites">
            {details.invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} timeZone={timeZone} canManage={isOwner} />
            ))}
          </ul>
        </div>
      )}
      {isOwner && <InviteForm />}
    </div>
  );
}

function InviteRow({ invite, timeZone, canManage }: { invite: PendingInvite; timeZone: string | null; canManage: boolean }) {
  const { run, error, pending, saved } = useApiAction();
  const expires = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: timeZone ?? "UTC" }).format(new Date(invite.expiresAt));
  const param = { id: invite.id };
  const invites = () => getApiClient().api.v1.household.invites[":id"];

  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          {invite.email} <span className="text-muted-foreground">expires {expires}</span>
        </span>
        {canManage && (
          <span className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run(() => invites().resend.$post({ param }))}
              aria-label={`Resend invite to ${invite.email}`}
            >
              Resend
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run(() => invites().$delete({ param }))}
              aria-label={`Cancel invite to ${invite.email}`}
            >
              Cancel
            </Button>
          </span>
        )}
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Done.</FormMessage>}
    </li>
  );
}

function InviteForm() {
  const { submit, error, pending, saved } = useApiAction();
  const formRef = useRef<HTMLFormElement>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { email: new FormData(event.currentTarget).get("email") };
    const sent = await submit(householdInviteCreateSchema, input, (json) => getApiClient().api.v1.household.invites.$post({ json }));
    if (sent) formRef.current?.reset();
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label="Invite someone by email" id="invite-email" name="email" type="email" autoComplete="off" />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Invite sent.</FormMessage>}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Sending…" : "Send invite"}
      </Button>
    </form>
  );
}
