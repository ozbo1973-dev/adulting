// Relative, not "@/lib/form-fields": Vitest doesn't resolve the "@/" alias, and appointment-text's tests import this module.
import { formFields } from "../../lib/form-fields";

// Form parsing for Reminders, in a plain module that plain modules (e.g. appointment-text.ts) can import too.

/** The Reminder offsets ticked in a form's `reminderMinutes` checkboxes (see ReminderChoices), as the API takes them. */
export function reminderMinutesFrom(form: FormData | HTMLFormElement) {
  return formFields(form).list("reminderMinutes").map(Number);
}
