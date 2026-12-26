import { z } from "zod";
import { nameSchema } from "./profile";

// The contract for /api/v1/admin, shared by the API and the web app.

export const ADMIN_USER_SEARCH_MAX_LENGTH = 200;

/** Part of a user's name or email, in any case. Blank lists everyone. */
export const userListFilterSchema = z.object({
  search: z.string().trim().max(ADMIN_USER_SEARCH_MAX_LENGTH).optional(),
});

export type UserListFilter = z.infer<typeof userListFilterSchema>;

/** The email is lower-cased, as Better Auth stores it. They set a password from the email they're sent. */
export const administratorAddSchema = z.strictObject({
  name: nameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
});

export type AdministratorAdd = z.infer<typeof administratorAddSchema>;

/** The API checks it matches exactly, so it isn't lower-cased here. */
const typedConfirmationEmail = z.string().trim();

export const administratorMakeOwnerSchema = z.strictObject({
  userId: z.string().min(1),
  email: typedConfirmationEmail,
});

export type AdministratorMakeOwner = z.infer<typeof administratorMakeOwnerSchema>;

/**
 * For an Owner with Partners, `newOwnerId` is the Partner to make Owner in their place; without it, the Partner who
 * joined first. It's ignored for anyone else.
 */
export const administratorDeleteUserSchema = z.strictObject({
  userId: z.string().min(1),
  email: typedConfirmationEmail,
  newOwnerId: z.string().min(1).optional(),
});

export type AdministratorDeleteUser = z.infer<typeof administratorDeleteUserSchema>;

export const administratorRemoveSchema = z.strictObject({
  email: typedConfirmationEmail,
});

export type AdministratorRemove = z.infer<typeof administratorRemoveSchema>;

/** The name as the Administrator typed it to confirm; the API checks it matches exactly. */
export const administratorDeleteHouseholdSchema = z.strictObject({
  name: z.string().trim(),
});

export type AdministratorDeleteHousehold = z.infer<typeof administratorDeleteHouseholdSchema>;
