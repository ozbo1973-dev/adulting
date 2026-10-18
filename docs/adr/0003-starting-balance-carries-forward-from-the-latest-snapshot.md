# A month's starting balance carries forward from the latest snapshot

The spec says a Budget Month's starting balance is "latest Balance Snapshots of in-view cash Accounts on or before the 1st; falls back to the prior month's ending balance". Read literally, the fallback never applies: with no snapshot on or before this 1st there is none before last month's either, so last month has no ending balance to fall back to. Adulting reads it per cash Account instead. A snapshot dated after the previous month's 1st and on or before this 1st is the starting balance as it is. An older one is the start of a chain of month endings: from the first 1st on or after it, each month ends at its start plus the Account's income, minus its expenses, plus Transfers in and minus Transfers out, up to this 1st. An Account with no snapshot by the 1st has no starting balance; the summary leaves it out of the starting and ending balances and prompts for a snapshot. When no Account in view has one, neither balance is shown.

## Considered Options

- **Literal reading** (latest snapshot on or before the 1st, however old): simplest, but a snapshot from last spring would be this month's start, ignoring every Transaction since.
- **Require a snapshot every month**: no balance is ever derived, as ADR 0001 prefers, but most months would show no starting balance until the user enters one for every cash Account.

## Consequences

- This is the one place a balance is computed from Transactions and Transfers, narrowing ADR 0001's "never derived from transactions". It only fills the months between snapshots, and a fresh snapshot resets the chain.
- Each Account's ending balance is its own start plus its own changes. When some Accounts in view have no starting balance, their income and expenses still count in the month's totals, so the ending balance won't equal the start plus the figures shown.
- A Transfer counts as in or out when it crosses the edge of the cash Accounts in view. Between two of them it nets out, as the spec asks for Transfers across Collections in the combined view. A Transfer from cash into a non-cash Account (an investment, a loan) is money out even in the combined view.
- An Account whose latest snapshot is old means loading every Transaction and Transfer since it.
