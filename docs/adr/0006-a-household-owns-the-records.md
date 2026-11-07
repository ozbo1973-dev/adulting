# A Household owns the records

The MVP scoped every record to the user who created it, leaving sharing for later. To let a spouse or partner see and change the same Budget, Vehicles, Appointments and Due Dates, every record now belongs to a Household instead of a user. Each user is in exactly one Household, either as its one Owner or as a Partner who joined by invite, and everyone in it sees and changes all of its records, with no access by area. Only personal things stay with the user: their profile, Connected Accounts and their own settings.

## Considered Options

- **Grants on the user's own records**: records stay owned by their user and the Owner grants others access. Every query becomes "mine or shared with me", each record's checks get harder, and "whose is this?" stays unclear for anything a Partner adds.
- **Access by area** (e.g. finances but not Vehicles): asked for by no one, and it multiplies every permission check.
- **Belonging to several Households**: would need a Household switcher and Reminders kept apart by Household; nothing calls for it.
- **Better Auth's organization plugin**: gives members, roles and invitations, but is built around many organizations per user with one active per session, and has no place for deleting records on joining or copying them on leaving. Households, their people and invites live in our own tables; Better Auth stays sign-in only.

## Consequences

- Moving every existing record from its user to a new Household for that user is a one-way migration.
- Two Households can't be merged. Accepting an invite deletes the invitee's own Household and records, after they confirm. A Partner who leaves or is removed gets a new Household holding a copy of the records as they stood, with nothing linking the two afterwards; a removed Partner keeps that copy even though the Owner removed them, since they could already see it all.
- Settings split: the due-soon window is the Household's and only the Owner changes it; time zone, Reminder send time and lead time, and Reminder emails stay each person's own.
