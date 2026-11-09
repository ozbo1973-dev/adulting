import { z } from "zod";

// The contract for /api/v1/household, shared by the API and the web app.

/** An invite's address, in the lower case Better Auth stores users' emails in. */
export const householdInviteCreateSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
});

export type HouseholdInviteCreate = z.infer<typeof householdInviteCreateSchema>;

/** Accepting an invite: `confirmed` once the invitee has agreed to what joining deletes or leaves behind. */
export const householdInviteAcceptSchema = z.strictObject({
  token: z.string().min(1),
  confirmed: z.boolean(),
});

export type HouseholdInviteAccept = z.infer<typeof householdInviteAcceptSchema>;
