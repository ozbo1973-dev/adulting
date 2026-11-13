# Better Auth for the Administrator role and impersonation, our own code for the rest

ADR 0006 kept Better Auth to sign-in only. Administrators widen that a little: the Administrator role and impersonation sessions use Better Auth's `admin` plugin, because both are about who is signed in and as whom, which Better Auth already owns. Listing and deleting users and Households stays in our own code, because deleting touches Households, Ownership passing to a Partner, and the records, none of which Better Auth knows about.

## Considered Options

- **Our own role and impersonation**: keeps Better Auth to sign-in only, but means writing session swapping and role checks ourselves, which is where security mistakes get made.
- **The plugin for everything, including deleting users**: its user removal knows nothing of Households, so it would leave a Household with no members behind, or remove an Owner without passing on Ownership.

## Consequences

- Impersonation is allowed only while the user has support access switched on. That check is ours, made before the plugin is asked to start a session.
