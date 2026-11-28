import { z } from "zod";
import { nameSchema } from "./profile";

// The contract for /api/v1/admin, shared by the API and the web app.

export const ADMIN_USER_SEARCH_MAX_LENGTH = 200;

/** The Users list's search: part of a user's name or email, in any case. Blank lists everyone. */
export const userListFilterSchema = z.object({
  search: z.string().trim().max(ADMIN_USER_SEARCH_MAX_LENGTH).optional(),
});

export type UserListFilter = z.infer<typeof userListFilterSchema>;

/** Add Administrator: their name and email, in the lower case Better Auth stores. They set a password from the email they're sent. */
export const administratorAddSchema = z.strictObject({
  name: nameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
});

export type AdministratorAdd = z.infer<typeof administratorAddSchema>;

/**
 * An email as the Administrator typed it to confirm an act, with the spaces around it trimmed. The API checks it
 * matches exactly, so it isn't lower-cased here.
 */
const typedConfirmationEmail = z.string().trim();

/** Make Owner: the Partner to make their Household's Owner, and their email as the Administrator typed it to confirm. */
export const administratorMakeOwnerSchema = z.strictObject({
  userId: z.string().min(1),
  email: typedConfirmationEmail,
});

export type AdministratorMakeOwner = z.infer<typeof administratorMakeOwnerSchema>;

/**
 * Delete user: the person to delete from the Household, and their email as the Administrator typed it to confirm.
 * For an Owner with Partners, `newOwnerId` is the Partner to make Owner in their place; without it, the Partner who
 * joined first. It's ignored for anyone else.
 */
export const administratorDeleteUserSchema = z.strictObject({
  userId: z.string().min(1),
  email: typedConfirmationEmail,
  newOwnerId: z.string().min(1).optional(),
});

export type AdministratorDeleteUser = z.infer<typeof administratorDeleteUserSchema>;

/** Remove Administrator: their email as the Administrator removing them typed it to confirm. */
export const administratorRemoveSchema = z.strictObject({
  email: typedConfirmationEmail,
});

export type AdministratorRemove = z.infer<typeof administratorRemoveSchema>;

/** Delete Household: its name as the Administrator typed it to confirm. The API checks it matches exactly. */
export const administratorDeleteHouseholdSchema = z.strictObject({
  name: z.string().trim(),
});

export type AdministratorDeleteHousehold = z.infer<typeof administratorDeleteHouseholdSchema>;
