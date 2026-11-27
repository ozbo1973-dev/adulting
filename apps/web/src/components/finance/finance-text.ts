// Relative, not "@/lib/form-fields": Vitest doesn't resolve the "@/" alias, and this module's tests import it.
import { formFields } from "../../lib/form-fields";

// Form parsing for the Budget's records, in a plain module so its tests can call it.
// An amount that can't be read is NaN, not left out, so an edit's partial contract refuses it instead of keeping the old one.

/** What a form's readers read: the form, or its data. */
type Source = Parameters<typeof formFields>[0];

/** An Account form's fields, as the API takes them; a blank website is none. */
export function accountFields(form: Source) {
  const { text } = formFields(form);
  return { name: text("name"), type: text("type"), collectionId: text("collectionId"), website: text("website") };
}

/** A balance snapshot form's date and amount, as the API takes them. */
export function snapshotFields(form: Source) {
  const { text, cents } = formFields(form);
  return { date: text("date"), amountCents: cents("amount") };
}

/** A planned amount form's amount, as the API takes it. */
export function plannedAmountFields(form: Source) {
  return { plannedCents: formFields(form).cents("amount") };
}

/** A Transaction form's fields, as the API takes them; no liability means it isn't a payment. */
export function transactionFields(form: Source) {
  const { text, optionalText, cents } = formFields(form);
  return {
    date: text("date"),
    amountCents: cents("amount"),
    description: text("description"),
    categoryId: text("categoryId"),
    accountId: text("accountId"),
    liabilityAccountId: optionalText("liabilityAccountId"),
  };
}

/** A Transfer form's fields, as the API takes them; a blank description is none. */
export function transferFields(form: Source) {
  const { text, cents } = formFields(form);
  return {
    date: text("date"),
    amountCents: cents("amount"),
    description: text("description"),
    fromAccountId: text("fromAccountId"),
    toAccountId: text("toAccountId"),
  };
}

/** A Due Date form's fields, as the API takes them; a blank amount, Account, Category or repeat is none. */
export function dueDateFields(form: Source) {
  const { text, optionalText, cents, whole } = formFields(form);
  return {
    title: text("title"),
    date: text("date"),
    repeat: optionalText("repeat"),
    amountCents: cents("amount"),
    accountId: optionalText("accountId"),
    categoryId: optionalText("categoryId"),
    reminderDays: whole("reminderDays"),
    autopay: text("autopay") === "on",
  };
}
