# Provider sign-ins need an email the provider has verified

The spec says Google and Microsoft sign-ins "count as email-verified" and link automatically to an existing user with the same email. Adulting honours that only when the provider itself vouches for the address: Google's `email_verified` claim, or a personal Microsoft account (tenant `9188040d-6c67-4c5b-b112-36a304b66dad`), whose address Microsoft verifies. Any other Google or Microsoft identity is refused outright: no user is created, linked or emailed (Better Auth `user.validateUserInfo`, error `unverified_provider_email`). Work and school Microsoft accounts, whose email claim is whatever their organisation typed in, are refused the same way under their own error, `work_school_microsoft_account`, so the user is told to use a personal account; that covers connecting an Outlook calendar too. Anyone with their own Entra tenant could otherwise claim someone else's address and sign in as them (the "nOAuth" pattern).

Automatic linking also requires the existing user's own email to be verified, so someone who registers a victim's address with a password, but never verifies it, can't keep that password once the victim signs in with Google.

## Considered Options

- **Trust every Google/Microsoft email**: matches the spec's wording, but makes account takeover by email claim trivial for anyone with an Entra tenant.
- **Let unverified provider sign-ins verify by email, like a password sign-up**: keeps work accounts usable, but creates a user bound to the signer's Microsoft account and mails a verification link to an address they may not own; clicking it hands that address to them.

## Consequences

- Work and school Microsoft accounts can't sign in or connect Outlook calendars yet. They can follow when Entra publisher verification lands (already planned for calendars), e.g. by trusting the `xms_edov` claim.
- A user who signed up with a password and never verified must verify (or sign in with the password) before Google/Microsoft will link to them.
