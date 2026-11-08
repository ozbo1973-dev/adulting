import { DUE_DATE_REMINDER_MAX_DAYS, DUE_DATE_REPEATS } from "@adulting/shared";
import { z } from "zod";
import { BALANCE_MAX_CENTS } from "./finance";

// The contract for /api/v1/due-dates, shared by the API and the web app.

export const DUE_DATE_TITLE_MAX_LENGTH = 100;

/** A Due Date's own fields. */
const dueDateFieldSchemas = {
  title: z
    .string("Enter a title, e.g. Rent")
    .trim()
    .min(1, "Enter a title, e.g. Rent")
    .max(DUE_DATE_TITLE_MAX_LENGTH, `Use at most ${DUE_DATE_TITLE_MAX_LENGTH} characters for the title`),
  /** Its first occurrence. */
  date: z.iso.date("Enter the date it's due"),
  /** How it repeats; null or left out, it doesn't. */
  repeat: z.enum(DUE_DATE_REPEATS, "Choose monthly or yearly").nullable().optional(),
  /** Whole cents, always positive; null or left out, it has no amount. */
  amountCents: z
    .int("Enter an amount in dollars and cents")
    .min(1, "Enter an amount more than zero")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount")
    .nullable()
    .optional(),
  /** One of the user's Accounts it's paid from or for; null or left out, none. */
  accountId: z.uuid("Choose one of your accounts").nullable().optional(),
  /** One of the user's expense Categories, active unless it's already the one set; null or left out, none. */
  categoryId: z.uuid("Choose one of your expense categories").nullable().optional(),
  /** How many days before each occurrence its Reminder is sent; DEFAULT_DUE_DATE_REMINDER_DAYS for a new one left out. */
  reminderDays: z
    .int("Enter the reminder in whole days")
    .min(0, "Enter 0 days or more")
    .max(DUE_DATE_REMINDER_MAX_DAYS, `Enter at most ${DUE_DATE_REMINDER_MAX_DAYS} days`)
    .optional(),
  /** Whether it's paid automatically, so it's never Overdue; off for a new one left out. */
  autopay: z.boolean("Choose whether it's on Autopay").optional(),
};

export const dueDateCreateSchema = z.strictObject(dueDateFieldSchemas);

export type DueDateCreate = z.infer<typeof dueDateCreateSchema>;

/** A partial update: only the fields sent change, and null clears the repeat, amount, Account or Category. */
export const dueDateUpdateSchema = dueDateCreateSchema.partial();

export type DueDateUpdate = z.infer<typeof dueDateUpdateSchema>;
