# Due Dates offer Transactions, never record them

The MVP kept Due Dates as Reminder sources only, so marking a bill paid never reached the Budget. Now marking a date of a Due Date paid offers a Transaction prefilled from the Due Date, which the user saves or skips. A saved one stays linked to that date. Nothing records a Transaction on the user's behalf, Autopay included: on each date of an Autopay Due Date the user gets a Reminder to mark it paid instead. Every Transaction stays a manual entry the user has checked (ADR 0001), and bills whose amount varies are recorded at what was actually paid.

## Considered Options

- **Record on mark paid**: marking paid can't finish until a Transaction is saved. A payment the user already entered from their bank would then be recorded twice, or need a "link existing Transaction" step.
- **Record Autopay on its date**: a scheduled job writes the Transaction when the date passes. That puts unchecked money records in the Budget at the Due Date's amount, not what was actually taken, and double-counts any the user also enters.
- **A status for unrecorded Autopay dates** (e.g. "Not recorded"): it would keep an ignored date visible until it's marked paid. Rejected: Autopay means the user needn't act, and an unrecorded payment already shows as an expense Category under plan.

## Consequences

- A Due Date gains an optional expense Category for the offer. Its Account is used by kind: a cash Account is the one paid from, and a liability is the one paid, with the cash Account to pay from left to the user.
- Unmarking a date deletes its linked Transaction after confirming. Editing or deleting the Transaction itself leaves the date marked paid, and a paid date with no Transaction can record one later. Deleting a Due Date keeps its Transactions.
- An Autopay date the user never marks paid leaves the Budget without its Transaction. That's accepted, and it's never Overdue.
