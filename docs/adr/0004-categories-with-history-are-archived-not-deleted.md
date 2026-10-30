# Categories with history are archived, not deleted

A Category is budget-level, so deleting one took it out of every Budget Month's plan and silently changed past months and year totals. Adulting now deletes a Category only when it has no Transactions and no non-zero planned amount in any Budget Month; deleting it removes its zero plan lines, which hold no history. Any other Category is archived instead: one flag on the Category for the whole Budget, as for Vehicles. An archived Category keeps every planned amount and Transaction it already has, still shows wherever history is shown, and takes nothing new: it isn't copied into a new Budget Month, can't be added to a month's plan, and can't have a Transaction recorded against it or moved onto it. Archiving and restoring change only the flag, never a month's plan.

## Considered Options

- **Keep delete, blocked only by Transactions** (the rule before this): a Category that was planned but never used could still be deleted, taking its planned amounts with it.
- **No delete at all**: archive is the only way out, so a Category made by mistake stays in the archived list for good.
- **Archive from a month**: the Category drops out of Budget Months from a chosen month on. Each month already holds its own plan, so history needs no boundary, and a boundary would need comparing against every month and its own editing.

## Consequences

- Delete is refused even for a Category with no Transactions once any month has planned a non-zero amount for it. A zero plan line doesn't count: the first Budget Month plans every Category at zero, and counting that would make a Category created by mistake impossible to delete.
- Year totals list an archived Category only for years in which it has a non-zero planned amount or Transactions, so it doesn't become a row of zeros in every later year.
- Archiving leaves existing months alone, including later ones that already plan the Category. Their planned amounts stay, editable and removable, until the user unplans them, and they can't get actuals because no new Transactions are allowed. The archive confirmation names those later months.
- Restoring doesn't re-add the Category to any month. A new month copies the latest month's plan, so a restored Category comes back into copies only once the user plans it again.
