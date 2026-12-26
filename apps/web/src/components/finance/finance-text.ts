import { formFields } from "@/lib/form-fields";

// Kept in a plain module so its tests can call it.
// An amount that can't be read is NaN, not left out, so an edit's partial contract refuses it instead of keeping the old one.

type Source = Parameters<typeof formFields>[0];

/** A blank website is none. */
export function accountFields(form: Source) {
  const { text } = formFields(form);
  return { name: text("name"), type: text("type"), collectionId: text("collectionId"), website: text("website") };
}

export function snapshotFields(form: Source) {
  const { text, cents } = formFields(form);
  return { date: text("date"), amountCents: cents("amount") };
}

export function plannedAmountFields(form: Source) {
  return { plannedCents: formFields(form).cents("amount") };
}

/** No liability Account means it isn't a payment. */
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

/** A blank description is none. */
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

/** A blank amount, Account, Category or repeat is none. */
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
