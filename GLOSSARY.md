# Adulting

A personal-management application that helps a user stay organized across areas of adult life, starting with Finances and Vehicles.

## Language

### Household

**Household**:
The people who share one set of Adulting records: its Budget, Vehicles, Appointments, Due Dates and Reminders. Everyone in it sees and changes all of them; each user is in exactly one Household. A Partner who leaves or is removed starts a Household of their own from a copy of its records, separate from then on.
_Avoid_: Account, team, organization, family, shared account

**Owner**:
The user who runs a Household: the only one who can change its settings, invite and remove Partners, or hand the role to a Partner (an Administrator can also hand it on, for an Owner who is gone). Each Household has exactly one, who can leave only once they've handed it over or have no Partners.
_Avoid_: Admin, primary user, main user

**Partner**:
A user who joined a Household by an invite sent to their email; a Household can have any number. Joining deletes the Household and records the user had before, once they confirm.
_Avoid_: Spouse, guest, collaborator

### Administration

**Administrator**:
A person who runs Adulting itself rather than a Household: they manage every user and Household, and aren't in one, so they have no records of their own. Their email can't be any user's. Distinct from a Household's **Owner**.
_Avoid_: Admin, superuser, staff, Owner

**Support Access**:
A user's permission for an Administrator to use Adulting as them, switched on by the user for 24 hours and off sooner if they choose. While using it, an Administrator can do what the user can, except change how they sign in or who is in their Household.
_Avoid_: Impersonation consent, sharing, delegation

**Action log**:
The record of everything Administrators have done: who did it, what, to whom, and when. Entries are never changed, and still read the same once whoever they name is gone.
_Avoid_: Audit trail, history, activity feed

**Feedback**:
A message a user sends from inside Adulting to the people who run it: a bug, an idea, or something else. Only Administrators see it, and it is never made public as written; it is kept after its sender is gone. An Administrator using Support Access can't send it as the user.
_Avoid_: Ticket, issue, report, support request

### Finance

**Baseline**:
Optional figures a user enters for one full calendar year before the Household's first budget month: a closing balance per account as of Dec 31, and one income and one expense total for the whole budget. Used as the starting point for changes and year-over-year comparisons, and always shown as entered by the user. A Household has up to 3 Baselines, for consecutive years.
_Avoid_: Opening import, prior-year data, starting totals, Baseline period

**Budget**:
A Household's single financial plan: its categories, budget months, and collections of accounts.
_Avoid_: Spreadsheet, ledger

**Collection**:
A named group of accounts within the budget (e.g. "Personal", "Rental property"); every account belongs to exactly one collection, and the budget view is the sum of all collections.
_Avoid_: Portfolio, group, account set

**Account**:
A named thing the user holds a balance in (e.g. "Wells Fargo Joint", "Joint Citi Card"), optionally with the website where the user manages it online; its type gives it an **Account Kind**.
_Avoid_: Wallet, holding; for its website: link, URL, portal

**Account Kind**:
What an account's type makes it: cash (checking, savings, cash), a liability (credit card, loan, mortgage, other) or another asset (property, investment, retirement, insurance, other). Finance rules go by kind: only cash accounts take transactions, and liabilities are subtracted in net worth.
_Avoid_: Account group, class, category

**Balance Snapshot**:
A user-entered balance for an account as of a date; the only source of account balances and net worth. Liability balances are entered as positive amounts owed.
_Avoid_: Statement, reading, valuation

**Net Worth**:
What the Household's Accounts are worth less what they owe, as of a date, from each Account's latest Balance Snapshot by then; an Account with none by then isn't counted. Estimated from entered balances only, never from Transactions or live prices.
_Avoid_: Balance, total, wealth

**Budget Month**:
One calendar month of the budget, holding its own copy of categories and planned amounts; a new month starts as a copy of the latest one. A month with no Transactions dated in it can be removed, taking only its own planned amounts with it.
_Avoid_: Period, cycle

**Category**:
A user-defined income or expense label that transactions are assigned to and that carries a planned amount in each budget month. An archived category keeps its planned amounts and transactions in every month that has them, but takes no new ones; only a category that was never given a planned amount or used can be deleted. Being set on a Due Date isn't use: deleting the category clears it from the Due Date.
_Avoid_: Bucket, envelope, hidden category

**Transaction**:
Income received into, or an expense paid out of, a cash account, counted when the cash moves; paying a card or loan is an expense, and card purchases themselves are not transactions.
_Avoid_: Entry, charge

**Transfer**:
A movement of money from one of the user's cash accounts to another of their accounts; never income or expense.
_Avoid_: Move, internal transaction

**Due Date**:
A user-defined finance date to be reminded about (e.g. a bill or tax payment), optionally with an amount, an account, an expense category and a monthly or yearly repeat. Marking one of its dates paid offers a prefilled transaction, which the user saves or skips; it never records one itself, and one saved stays linked to that date.
_Avoid_: Bill, payment, deadline

**Autopay**:
Whether a Due Date is paid automatically, so it is never Overdue; one without Autopay is handled by the user. On each of its dates the user is reminded to mark it paid, so its transaction can be recorded; ignoring that leaves it unrecorded, never Overdue. Off unless the user turns it on.
_Avoid_: Automatic payment, auto-debit, recurring payment

### Vehicles

**Vehicle**:
A car, truck, motorcycle or similar the user owns and keeps maintenance records for; an archived vehicle keeps its history but no longer has anything due.
_Avoid_: Car, auto, asset

**Maintenance Item**:
Something the user keeps up with for a vehicle, mechanical work or a paperwork renewal such as registration, with a date interval, a mileage interval, both, or a single one-time due point. It repeats either from when it was last completed or on a fixed date.
_Avoid_: Service, task, schedule, renewal

**Service Record**:
A record of maintenance actually done on a vehicle: date, mileage, cost, shop and notes. It may complete several Maintenance Items at once, or none (e.g. a one-off repair). A renewal is logged as one, with the fee as its cost.
_Avoid_: Maintenance log, job, repair

**Mileage Reading**:
An odometer reading for a vehicle as of a date; the mileage on a Service Record also counts as one.
_Avoid_: Odometer, current mileage

### Due status

**Due Soon**:
A Maintenance Item within the user's due-soon window (by default 30 days or 500 miles) of its next due point, or a Due Date within its Reminder lead time of its next date not yet marked paid.
_Avoid_: Upcoming, pending, late

**Overdue**:
A Maintenance Item past either of its due points, or a date of a Due Date without Autopay that has passed without the user marking it paid. Only dates since the Due Date was created, or Autopay last turned off, can be Overdue.
_Avoid_: Late, missed, past due

### Sign-in

**Connected Account**:
A Google or Microsoft account the user has linked to Adulting, used to sign in, to create calendar events, or both. Distinct from a finance **Account**.
_Avoid_: Login, linked account, account (alone)

### Reminders

**Reminder**:
A notice sent to everyone in the Household, each in the app and optionally by email by their own settings, that something needs attention: a Maintenance Item becoming Due Soon or Overdue, an upcoming Appointment, or a finance due date.
_Avoid_: Alert, notification (alone), alarm

**Reminder Source**:
The kind of record a Reminder is about: an Appointment, a Maintenance Item or a Due Date. Each kind can have its Reminder emails turned on or off separately, and a Reminder its record no longer calls for (e.g. an Appointment cancelled or moved) is withdrawn rather than sent.
_Avoid_: Trigger, origin, reminder type

### Calendars

**Appointment**:
A scheduled time for something the user has to attend, with a title, date, time, location and notes, optionally linked to a Vehicle or Maintenance Item. It can be cancelled, or marked done once attended; marking one for a Vehicle done offers to log a prefilled Service Record, never logging one itself. It can be added to one connected calendar or downloaded as an `.ics` file.
_Avoid_: Event, booking, meeting

**Calendar Event**:
An Appointment's copy on the connected calendar it's added to, kept in step one way: editing the Appointment updates it, and cancelling or deleting it deletes it; changes made in the calendar aren't brought back. Each shows as added, failed (with retry) or needing a reconnect. Disconnecting the account leaves its events in place. It belongs to whoever's calendar it's on: someone leaving a Household takes theirs with their copy of its Appointments. An `.ics` download is not one: it's a one-off copy.
_Avoid_: Entry, Appointment (for the calendar's copy)
