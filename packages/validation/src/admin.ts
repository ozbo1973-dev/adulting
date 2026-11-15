import { z } from "zod";
import { nameSchema } from "./profile";

// The contract for /api/v1/admin, shared by the API and the web app.

export const ADMIN_USER_SEARCH_MAX_LENGTH = 200;

/** The Users list's search: part of a user's name or email, in any case. Blank lists everyone. */
export const adminUserFilterSchema = z.object({
  search: z.string().trim().max(ADMIN_USER_SEARCH_MAX_LENGTH).optional(),
});

export type AdminUserFilter = z.infer<typeof adminUserFilterSchema>;

/** Add Administrator: their name and email, in the lower case Better Auth stores. They set a password from the email they're sent. */
export const administratorAddSchema = z.strictObject({
  name: nameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
});

export type AdministratorAdd = z.infer<typeof administratorAddSchema>;

/**
 * Make Owner: the Partner to make their Household's Owner, and their email as the Administrator typed it to confirm.
 * The API checks it matches exactly, so it isn't lower-cased here.
 */
export const adminMakeOwnerSchema = z.strictObject({
  userId: z.string().min(1),
  email: z.string().trim(),
});

export type AdminMakeOwner = z.infer<typeof adminMakeOwnerSchema>;

/**
 * Delete user: the person to delete from the Household, and their email as the Administrator typed it to confirm.
 * The API checks it matches exactly, so it isn't lower-cased here. For an Owner with Partners, `newOwnerId` is the
 * Partner to make Owner in their place; without it, the Partner who joined first. It's ignored for anyone else.
 */
export const adminDeleteUserSchema = z.strictObject({
  userId: z.string().min(1),
  email: z.string().trim(),
  newOwnerId: z.string().min(1).optional(),
});

export type AdminDeleteUser = z.infer<typeof adminDeleteUserSchema>;

/** Delete Household: its name as the Administrator typed it to confirm. The API checks it matches exactly. */
export const adminDeleteHouseholdSchema = z.strictObject({
  name: z.string().trim(),
});

export type AdminDeleteHousehold = z.infer<typeof adminDeleteHouseholdSchema>;
