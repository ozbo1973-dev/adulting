"use client";

import type { HouseholdDetails, HouseholdPerson, PendingInvite } from "@adulting/api";
import { householdInviteCreateSchema } from "@adulting/validation";
import { useRef } from "react";
import { Field } from "@/components/auth/form-parts";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { useConfirm } from "@/components/forms/use-confirm";
import { NotDuringSupportAccess } from "@/components/settings/not-during-support-access";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

const roleNames = { owner: "Owner", partner: "Partner" } as const;

/**
 * Settings' Household section: everyone sees who's in it and who's invited; only the Owner gets the controls.
 * Without `canChangePeople` (an Administrator using Support Access), there's no leaving, removing or handing over.
 */
export function HouseholdSettings({
  details,
  timeZone,
  canChangePeople,
}: {
  details: HouseholdDetails;
  timeZone: string | null;
  canChangePeople: boolean;
}) {
  const isOwner = details.role === "owner";
  const hasPartners = details.members.length > 1;
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2" aria-label="People in your Household">
        {details.members.map((person) => (
          <li key={person.userId} className="flex flex-col gap-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span>
                {person.name} <span className="text-muted-foreground">{person.email}</span>
              </span>
              <span className="flex items-baseline gap-2">
                <span className="text-muted-foreground">{roleNames[person.role]}</span>
                {canChangePeople && isOwner && person.role === "partner" && (
                  <>
                    <MakeOwnerButton person={person} />
                    <RemoveButton person={person} />
                  </>
                )}
              </span>
            </div>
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
      {canChangePeople ? (
        <LeaveHousehold blockedByPartners={isOwner && hasPartners} />
      ) : (
        <NotDuringSupportAccess what="leave the Household, remove Partners or hand it over" />
      )}
    </div>
  );
}

const copyExplanation = "own Household with a copy of the records as they are now";

function RemoveButton({ person }: { person: HouseholdPerson }) {
  const { run, error, pending } = useApiAction();
  const { ask, dialog } = useConfirm();

  async function remove() {
    const message = `Remove ${person.name}? They'll get their ${copyExplanation}, and lose access to this one straight away.`;
    if (!(await ask({ title: `Remove ${person.name}?`, message, confirmLabel: "Remove", destructive: true }))) return;
    void run(() => getApiClient().api.v1.household.partners[":userId"].$delete({ param: { userId: person.userId } }));
  }

  return (
    <>
      {dialog}
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void remove()} aria-label={`Remove ${person.name}`}>
        Remove
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </>
  );
}

/** Hands the Owner role to a Partner, the Owner becoming a Partner. */
function MakeOwnerButton({ person }: { person: HouseholdPerson }) {
  const { run, error, pending } = useApiAction();
  const { ask, dialog } = useConfirm();

  async function makeOwner() {
    const message = `Make ${person.name} the Owner? You'll become a Partner, and lose the Owner's controls: changing the Household's settings, inviting, removing and handing over.`;
    if (!(await ask({ title: `Make ${person.name} the Owner?`, message, confirmLabel: "Make Owner", destructive: false }))) return;
    void run(() => getApiClient().api.v1.household.partners[":userId"]["make-owner"].$post({ param: { userId: person.userId } }));
  }

  return (
    <>
      {dialog}
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void makeOwner()} aria-label={`Make ${person.name} the Owner`}>
        Make Owner
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </>
  );
}

/** Leaving, for a Partner or an Owner on their own; an Owner with Partners is told what to do first. */
function LeaveHousehold({ blockedByPartners }: { blockedByPartners: boolean }) {
  const { run, error, pending } = useApiAction();
  const { ask, dialog } = useConfirm();

  async function leave() {
    const message = `Leave this Household? You'll get your ${copyExplanation}, and lose access to this one straight away.`;
    if (!(await ask({ title: "Leave this Household?", message, confirmLabel: "Leave", destructive: true }))) return;
    void run(() => getApiClient().api.v1.household.leave.$post());
  }

  return (
    <div className="flex flex-col gap-2">
      {dialog}
      <Button type="button" variant="outline" className="self-start" disabled={pending || blockedByPartners} onClick={() => void leave()}>
        Leave Household
      </Button>
      {blockedByPartners && <p className="text-muted-foreground text-sm">Hand the Household over or remove your Partners before you leave.</p>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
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
