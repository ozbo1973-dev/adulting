# Cash-basis budget, with balances only from user-entered snapshots

Adulting's budget counts money when it leaves or enters a cash account (checking, savings, cash): paying a credit card or loan is an expense, card purchases are not recorded, and transfers are never income or expense. Account balances (including debt and net worth) come only from user-entered balance snapshots and are never derived from transactions. This matches how the reference spreadsheet is actually used, avoids double-counting a card purchase and its payment, and spares the MVP from reconciling a computed balance against reality when every entry is manual.

## Considered Options

- **Accrual for cards** (card purchases are expenses, card payments are transfers): more accurate per-category spending, but diverges from the user's habit and requires every card purchase to be entered.
- **Balances derived from transactions**: one source of truth, but needs complete transaction history and opening balances for every account, including investments and loans that never see transactions; drift would be constant without bank sync.

## Consequences

- Transactions require a cash-type account; liability and investment accounts only receive snapshots.
- A budget month's starting balance is derived from cash-account snapshots, falling back to the prior month's computed ending balance (see ADR 0003).
- Moving to accrual or derived balances later means migrating existing user data, which is why this is recorded.
