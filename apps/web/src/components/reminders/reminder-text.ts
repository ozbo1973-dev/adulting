// Form parsing for Reminders, in a plain module that plain modules (e.g. appointment-text.ts) can import too.

/** The Reminder offsets ticked in a form's `reminderMinutes` checkboxes (see ReminderChoices), as the API takes them. */
export function reminderMinutesFrom(data: FormData) {
  return data.getAll("reminderMinutes").map(Number);
}
