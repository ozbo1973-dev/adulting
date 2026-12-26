import { formFields } from "@/lib/form-fields";

// Form parsing for Reminders, in a plain module that plain modules (e.g. appointment-text.ts) can import too.

/** Reads the `reminderMinutes` checkboxes ReminderChoices renders. */
export function reminderMinutesFrom(form: FormData | HTMLFormElement) {
  return formFields(form).list("reminderMinutes").map(Number);
}
