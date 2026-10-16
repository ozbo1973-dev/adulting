import { ACCOUNT_TYPES } from "@adulting/shared";
import { z } from "zod";

// The contract for /api/v1/budget, /collections and /accounts, shared by the API and the web app.

export const FINANCE_NAME_MAX_LENGTH = 100;

function financeNameSchema(required: string) {
  return z
    .string(required)
    .trim()
    .min(1, required)
    .max(FINANCE_NAME_MAX_LENGTH, `Use at most ${FINANCE_NAME_MAX_LENGTH} characters`);
}

export const collectionInputSchema = z.strictObject({ name: financeNameSchema("Enter a collection name") });

export type CollectionInput = z.infer<typeof collectionInputSchema>;

export const accountTypeSchema = z.enum(ACCOUNT_TYPES, "Choose an account type");

export const accountCreateSchema = z.strictObject({
  name: financeNameSchema("Enter an account name"),
  type: accountTypeSchema,
  collectionId: z.uuid("Choose a collection"),
});

export type AccountCreate = z.infer<typeof accountCreateSchema>;

/** A partial update: only the fields sent change. Changing `collectionId` moves the Account. */
export const accountUpdateSchema = accountCreateSchema.partial();

export type AccountUpdate = z.infer<typeof accountUpdateSchema>;
