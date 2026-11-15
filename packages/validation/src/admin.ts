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
