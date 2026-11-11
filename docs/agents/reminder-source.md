# Adding a Reminder Source

A Reminder Source (see `GLOSSARY.md`) is a kind of record whose Reminders the 15-minute sweep sends: Appointments, Maintenance Items, Due Dates. Copy Due Dates: read its files below rather than surveying the other sources. Maintenance Items is the one to read only when sends depend on more than the record's own fields (mileage readings, completion cycles).

| Layer | Due Dates' file | Wire it up in |
| --- | --- | --- |
| Sends and text, pure | `dueDateReminderSends`, `dueDateReminder`, `dueDateOverdueReminderSends`, `dueDateOverdueReminder`, `dueDateAutopayReminderSends`, `dueDateAutopayReminder` in `packages/shared/src/due-dates.ts` (+ `.test.ts`) | `packages/shared/src/index.ts` |
| Delivery link | `dueDateId` column and index on `reminderDelivery` in `packages/database/src/schema/reminders.ts` | a migration (`pnpm db:generate`) |
| Email preference | `dueDateReminderEmails` in `packages/database/src/schema/preferences.ts`, `preferenceSchemas` in `packages/validation/src/profile.ts`, and `EffectivePreferences` with its default in `withDefaults` (`packages/shared/src/preferences.ts`) | a checkbox in `apps/web/src/components/profile/preferences-form.tsx` |
| Scheduling | `scheduleDueDateReminders` in `packages/api/src/due-date-reminders.ts` (+ `.test.ts`, through the Hono app) | each write of the record (`packages/api/src/due-dates.ts`), inside its transaction |
| Timing preferences | | `updatePreferences` in `packages/api/src/preferences.ts`: reschedule `"all"` |
| Reminder Source adapter | `dueDateReminderSource` in `packages/api/src/due-date-reminders.ts` (the `ReminderSource` interface is in `reminder-source.ts`): its column, `load` with each record's `text` (undefined once withdrawn) and email `link`, `kind`, `emailsOn`, `afterSent` only if sending one schedules the next, and `dueStatuses` only if its records fall Due Soon and Overdue (as Maintenance Items' and Due Dates' do, for the Reminders' Badge; it answers by record id and delivery key, so a Due Date's Reminder shows the status of the date it's about) | `REMINDER_SOURCES` in `packages/api/src/reminders.ts`, the `column` union in `reminder-source.ts`, and a `sources` entry in `reminder-sources.test.ts` |
| Seed | `packages/api/src/seed/due-dates.ts`, some within their Reminder window | `packages/api/src/seed/index.ts`, the comment in `seed/reminders.ts`, and the titles in `seed/seed.test.ts` |
| Docs | | the Reminder sweep paragraph in `README.md` |

## Gotchas

- **Everything runs across the Household.** A schedule works out sends for each of `reminderRecipients(db, householdId)` on that person's own preferences, and every row carries `householdId`. A send already made to one person says nothing about another: compare rows by `recipientKey` (person and delivery key), and drop a pending row of someone no longer in the Household. `dueAfterFor` gives the option that keeps someone to what falls due after they joined (`household_member.joined_at`, kept whatever their role becomes): compare a send's own time before it's caught up to now, never a row's `sendAt`, which a reschedule moves. Anything the record itself decides (withdrawal, a Due Date's days before) is shared.
- **`text` and `emailsOn` are per person.** A source's `text(deliveryKey, userId)` answers for that person, as an Appointment's lead times and time zone differ by person; an Appointment's own `reminderMinutes` are only those of `remindersSetBy`.
- **One delivery key per intended send, per person** (`due-date:<id>:<YYYY-MM-DD>`, unique together with `userId`). The unique pair is what stops a send twice however often the record is saved; a send already made (`sentAt` set) is never moved or deleted.
- **Keep one send ahead.** Schedule up to the first send still in the future, and have the adapter's `afterSent` reschedule the claimed records, so sending one adds the next.
- **A rescheduled send drops pending rows the record no longer makes**, except ones already due (sweeps were missed): those stay for the next sweep to catch up.
- **The new preference needs its default in `withDefaults`** (`packages/shared/src/preferences.ts`); typecheck fails on `preferenceSchemas` until `EffectivePreferences` has the key, and on `withDefaults` until it has a default.
- **The new preference column breaks `toEqual`** in `packages/api/src/profile.test.ts`, `packages/shared/src/preferences.test.ts` and the Settings flow in `apps/web/e2e/settings.spec.ts`: add it to their expectations.
- **An e2e flow sees a Reminder arrive** as the new user in `apps/web/e2e/new-user.spec.ts`, not the demo user, whose unread count other specs assert. `runReminderSweep()` in `apps/web/e2e/server.ts` runs the real sweep, for every user, so `playwright.config.ts` runs that spec last. A send due later can be brought forward to now, as `bringAppointmentRemindersDue` does, instead of waiting for it.
- **Merge Danger:** the migration adds nullable columns to the populated `reminder_delivery` and `user_preferences` tables; say whether it backfills.
- **CRLF from Write or Python on Windows** is converted on `git add` by `.gitattributes`; leave it.
