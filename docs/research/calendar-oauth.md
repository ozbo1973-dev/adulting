# Research: Google and Outlook calendar integrations before launch

- Ticket: [#5](https://github.com/ozbo1973-dev/adulting/issues/5) (parent map [#2](https://github.com/ozbo1973-dev/adulting/issues/2))
- Spec: `docs/initial/Adulting_MVP_Specification_v0.4.md`, section 8
- Researched: 2026-10-12. Every claim cites the primary source it came from. Items marked **Inference** are my reasoning from those sources and are not stated outright in them.

## TL;DR

| | Google Calendar | Microsoft Outlook (Graph) |
|---|---|---|
| Minimal scopes | `calendar.calendarlist.readonly` (list) + `calendar.events.owned` (create on calendars the user owns). Use `calendar.events` only if writing to calendars the user doesn't own is needed. | `Calendars.ReadWrite` (covers list + create) + `offline_access` (refresh tokens). |
| Review gate | Calendar scopes are **sensitive**, so the app needs **OAuth app verification** (homepage, privacy policy, Search Console domain verification, per-scope justification, demo video). **No CASA security assessment**, which only applies to restricted scopes. | No Microsoft review for these scopes; users can consent without an admin. Work/school tenants may still **block consent to apps from unverified publishers**, and **publisher verification** needs a Microsoft AI Cloud Partner Program (Partner Center) account. |
| Published timeline | 3–5 business days "typically" (dev docs). The FAQ estimates 10 business days, "not guaranteed". | Publisher verification takes "minutes" once the Partner Center prerequisites are met. Partner Center business verification is a separate step with its own wait. |
| Without the gate | Unverified-app warning screen, plus a **100 new-user cap over the project's lifetime** that can't be reset. "Testing" status issues refresh tokens that **expire in 7 days**. | Personal accounts work. Some work/school users get blocked or warned, depending on their tenant's policy. |
| Idempotent create | Client-supplied event `id` (base32hex, 5–1024 chars, unique per calendar). A retry returns **409 "The requested identifier already exists"**, which we treat as success. | `transactionId` on the event, which the server uses to avoid creating the event twice when the client retries. |
| Refresh | Refresh tokens are only issued on first consent unless `access_type=offline` + `prompt=consent`. They die after 6 months unused or when the user revokes access. There is a 100-tokens-per-account-per-client limit. | Each refresh **rotates** the refresh token, so we must save the new one. Default lifetime is 90 days for web apps. |
| Better Auth | Reuse works: `linkSocial({ provider, scopes })` adds scopes incrementally to the linked account. `getAccessToken` refreshes automatically. Set `encryptOAuthTokens: true` (default `false`). | Same. The built-in Microsoft provider already requests `offline_access` and defaults to tenant `common`. |

**Launch risk:** Microsoft is low risk for personal accounts and medium for work accounts (publisher verification). The real launch gate is Google verification. It is short on paper (days to about 2 weeks), but it depends on a live public homepage and privacy policy on a verified domain, plus a demo video of the finished connect flow. So it can only start once the feature is built and deployed to the production domain. Any rejection round-trip adds time to the critical path.

---

## 1. Google Calendar

### 1.1 Scopes

All the operations we need, with the scopes that permit them:

- `calendarList.list` accepts any one of `calendar.readonly`, `calendar`, `calendar.calendarlist`, `calendar.calendarlist.readonly`. Its `minAccessRole` parameter can filter to `owner`/`writer`. Source: [calendarList.list reference](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list).
- `events.insert` accepts any one of `calendar`, `calendar.events`, `calendar.app.created`, `calendar.events.owned`. Source: [events.insert reference](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).
- Scope meanings, from [Choose Google Calendar API scopes](https://developers.google.com/workspace/calendar/api/auth):
  - `calendar.events.owned`: "See, create, change, and delete events on Google calendars you own."
  - `calendar.events`: "View and edit events on all your calendars."
  - `calendar.app.created`: "Make secondary Google calendars, and see, create, change, and delete events on them."
  - `calendar.calendarlist.readonly`: "See the list of Google calendars you're subscribed to."

**Recommendation (inference):** request `calendar.calendarlist.readonly` + `calendar.events.owned`, and filter the picker to `minAccessRole=owner`. That covers "pick a calendar and create an event" with the least access. It also allows later update and delete of events we created, which we'll need if an appointment is edited or cancelled. If users must be able to write to a shared family calendar they don't own, `calendar.events` is required instead. The alternative `calendar.app.created` would force all events into an Adulting-created secondary calendar, which conflicts with "select a connected calendar" in spec section 8.

### 1.2 Sensitivity and verification

- Google's [scopes reference](https://developers.google.com/identity/protocols/oauth2/scopes) says "Sensitive scopes, indicated in the Google Cloud Console, require review by Google". It does not print a per-scope label. The [sensitive-scope verification page](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) gives "reading events stored in Google Calendar" as an example of a sensitive scope.
- Restricted scopes are the tier that requires a CASA security assessment: "stores or transmits restricted scope data on servers" requires assessment by "Google-empanelled security assessors" and re-assessment "at least every 12 months" ([restricted-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)). The [verification FAQ](https://support.google.com/cloud/answer/13463817?hl=en) ties the security assessment to restricted scopes only. **No Calendar scope is a restricted scope, so no CASA.** Caveat: Google doesn't publish a per-scope table. Confirm each chosen scope's label in the Cloud Console's Data Access page when configuring the consent screen.
- Sensitive-scope verification requirements ([source](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)):
  - A public homepage describing the app, "not just accessible to your site's logged-in users".
  - A privacy policy on the same domain, linked from the consent screen, that discloses how Google user data is accessed, used, stored and shared.
  - Authorized domains verified in Google Search Console.
  - Accurate branding (app name, support email, links).
  - A per-scope justification explaining why a narrower scope won't work.
  - A demo video (YouTube, unlisted, English) showing the full grant flow, the consent screen with the app name, the client ID in the address bar, and the feature each scope enables.
- Timeline: "typically takes 3-5 business days" ([dev docs](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)). The FAQ says "10 Business days" for sensitive and "6 weeks" for restricted, adding "these estimates are not guaranteed" and that they "will vary based on developer responsiveness" ([FAQ](https://support.google.com/cloud/answer/13463817?hl=en)).
- All apps, verified or not, must follow the Google API Services User Data Policy ([When verification is not needed](https://support.google.com/cloud/answer/13464323?hl=en)).

### 1.3 Unverified and testing caps

- Unverified apps using sensitive scopes show the unverified-app screen and are limited to "100 new users in total" ([Unverified apps](https://support.google.com/cloud/answer/7454865)). The cap "applies over the entire lifetime of the project, and it cannot be reset or changed" ([FAQ](https://support.google.com/cloud/answer/13463817?hl=en)).
- Verification is not needed for personal use ("fewer than 100 users") or for development/testing/staging, but those apps still get the unverified screen and the 100-user cap ([When verification is not needed](https://support.google.com/cloud/answer/13464323?hl=en)).
- A project in "Testing" status with an external user type is "issued a refresh token expiring in 7 days" ([Google OAuth 2.0 overview](https://developers.google.com/identity/protocols/oauth2)). A closed beta in Testing mode would therefore force users to reconnect weekly.
- The scopes the app code requests must match the consent-screen configuration, or the unverified screen appears ([Unverified apps](https://support.google.com/cloud/answer/7454865)).

### 1.4 Tokens and reconnection

From the [Google OAuth 2.0 overview](https://developers.google.com/identity/protocols/oauth2):

- A refresh token stops working when:
  - the user revokes access,
  - it goes unused for six months,
  - the app is in Testing status (7-day expiry),
  - a time-based grant expires,
  - an admin restricts the service (`admin_policy_enforced`).
- There is "a limit of 100 refresh tokens per Google Account per OAuth 2.0 client ID". Beyond that, the oldest tokens stop working.
- Users can grant only some of the requested scopes. The response's scopes "may not match" the request, so check the scopes that were actually granted and disable the dependent feature if one is missing.
- Better Auth notes that "Google only issues a refresh token the first time a user consents to your app". It recommends `accessType: "offline"` and `prompt: "select_account consent"` to always get one ([Better Auth Google docs](https://www.better-auth.com/docs/authentication/google)).

### 1.5 Idempotent event creation

- `events.insert` accepts a client-specified `id`. The rules are: characters "used in base32hex encoding, i.e. lowercase letters a-v and digits 0-9", length 5–1024, and unique per calendar ([events.insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)).
- On a duplicate ID the API returns **409** "The requested identifier already exists". Either generate a new ID or call update instead ([Calendar API errors](https://developers.google.com/workspace/calendar/api/guides/errors)).
- Caveat from the reference: "we cannot guarantee that ID collisions will be detected at event creation time" ([events.insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)).
- Use exponential backoff for 403/429 `rateLimitExceeded` and for 5xx ([errors guide](https://developers.google.com/workspace/calendar/api/guides/errors)).
- **Inference:** derive the event ID from Adulting's own sync-record UUID. A lowercase UUID with hyphens removed is 32 hex characters, and hex is a subset of base32hex, so it's valid. Persist the ID before the first call and reuse it on every retry. Treat 409 as "already created" and `GET` the event to confirm. If the user deleted the event in Google and Adulting re-sends it, the ID may still be taken. In that case, mint a new sync ID rather than looping on 409.

## 2. Microsoft Outlook Calendar (Microsoft Graph)

### 2.1 Permissions

- Create event (`POST /me/calendars/{id}/events`): least privileged is `Calendars.ReadWrite` for both "Delegated (work or school account)" and "Delegated (personal Microsoft account)" ([Create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0)).
- List calendars (`GET /me/calendars`): least privileged is `Calendars.ReadBasic`, and `Calendars.ReadWrite` is listed as a higher permission that also works. The response includes `canEdit` and `owner`, which the calendar picker can use for filtering ([List calendars](https://learn.microsoft.com/en-us/graph/api/user-list-calendars?view=graph-rest-1.0)).
- `Calendars.ReadWrite` (delegated): "AdminConsentRequired: No", described as "Allows the app to create, read, update, and delete events in user calendars" ([permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference)).
- `offline_access` must be explicitly requested on the v2.0 endpoint to receive refresh tokens ([Scopes and permissions](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc)).

**Recommendation:** request `Calendars.ReadWrite offline_access`. Calendar listing is covered by the same scope.

### 2.2 App registration and account types

- To support both work/school and personal accounts, register the app with `signInAudience = AzureADandPersonalMicrosoftAccount` ("Accounts in any organizational directory ... and personal Microsoft accounts"). That audience allows a maximum of two client secrets and a maximum of 30 permissions per resource ([supported account types](https://learn.microsoft.com/en-us/entra/identity-platform/supported-accounts-validation)).
- Better Auth's Microsoft provider defaults the tenant to `common`. Its default scopes are `openid profile email User.Read offline_access` ([Better Auth source, `microsoft-entra-id.ts`](https://github.com/better-auth/better-auth/blob/main/packages/core/src/social-providers/microsoft-entra-id.ts)). Better Auth's [Microsoft docs](https://www.better-auth.com/docs/authentication/microsoft) show `tenantId: 'common'`.

### 2.3 Consent and publisher verification

- By default, "all users are allowed to consent to applications for permissions that don't require administrator consent". Microsoft *recommends* tenants "allow user consent only for applications that have been published by a verified publisher" (built-in policy `microsoft-user-default-low`). Admins can also disable user consent entirely ([Configure user consent](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent)).
- When risk-based step-up consent is enabled, users "can't consent to most newly registered multitenant apps that aren't publisher verified" (apps registered after November 8, 2020 that request more than basic sign-in/profile in other tenants) ([Publisher verification overview](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview)).
- Publisher verification requirements ([same source](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview)):
  - A verified Microsoft AI Cloud Partner Program (Partner Center) account, using the partner global account.
  - The app registered with a Microsoft Entra work/school account. "Apps that are registered by using a Microsoft account can't be publisher verified."
  - A publisher domain that isn't `*.onmicrosoft.com` and matches the CPP verification email domain or a DNS-verified custom domain.
  - An initiator with Entra Application Administrator or Cloud Application Administrator plus a CPP Partner Admin or Account Admin role, signed in with MFA.
- Once the prerequisites are met, verification takes "minutes" and costs nothing.
- **Inference:** personal Outlook.com accounts aren't governed by tenant consent policies, so they work without publisher verification. Work/school users are blocked or warned depending on their tenant. The app should be registered in an Entra tenant from the start, not under a personal Microsoft account, so that it can be publisher verified later.

### 2.4 Tokens and reconnection

From [Refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens):

- Default refresh-token lifetime is 90 days for web apps, and 24 hours for SPA redirect URIs. Our server-side flow is a web app, so 90 days applies.
- "Refresh tokens replace themselves with a fresh token upon every use". The old one is not revoked, so "securely delete the old refresh token after acquiring a new one". **Persist the rotated token on every refresh.**
- Refresh tokens can be revoked at any time (user or admin revocation, some admin password resets). "Your app should handle such revocations gracefully by redirecting the user to an interactive sign-in prompt."

### 2.5 Idempotent event creation

- Event `transactionId`: "A custom identifier specified by a client app for the server to avoid redundant POST operations in case of client retries to create the same event." It is immutable after create and only returned if set ([event resource](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0)). The Create-event example sets it "to reduce unnecessary retries on the server" ([Create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0)).
- The docs don't state the dedupe window or the exact response on a deduplicated retry. **Inference:**
  - Treat `transactionId` as best-effort.
  - Persist it before the first call and reuse it on retries.
  - Record the returned event `id` with `Prefer: IdType="ImmutableId"` so the ID survives moves. Default IDs change "when the item is moved from one container ... to another" ([event resource](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0)).
  - Optionally stamp a `singleValueExtendedProperty` with the Adulting sync ID so a reconciliation `$filter` can find an orphaned event.

## 3. Better Auth: reuse the sign-in tokens or use a separate connection flow?

- Better Auth stores `accessToken`, `refreshToken`, `accessTokenExpiresAt` and `refreshTokenExpiresAt` on the `account` table ([database concepts](https://www.better-auth.com/docs/concepts/database)). Encryption is opt-in: `account.encryptOAuthTokens`, "Default: `false`" ([options reference](https://www.better-auth.com/docs/reference/options)).
- Incremental scopes: "You can request additional scopes by using the `linkSocial` method with the same provider". It needs v1.2.7+ to avoid "Social account already linked" errors ([OAuth concepts](https://www.better-auth.com/docs/concepts/oauth), [Google docs](https://www.better-auth.com/docs/authentication/google)). Google incremental authorization is on by default (`includeGrantedScopes`).
- `getAccessToken`: "If its access token is expired, Better Auth refreshes it before returning it". `refreshToken` forces an immediate refresh ([OAuth concepts](https://www.better-auth.com/docs/concepts/oauth)). The Microsoft provider's refresh path re-sends the configured scopes ([source](https://github.com/better-auth/better-auth/blob/main/packages/core/src/social-providers/microsoft-entra-id.ts)).
- Signed-in users can link providers explicitly with `linkSocial()`, including email/password users ([users & accounts](https://www.better-auth.com/docs/concepts/users-accounts)). Linking a calendar account whose email differs from the user's needs `accountLinking.allowDifferentEmails: true`, which is a global setting ([options reference](https://www.better-auth.com/docs/reference/options)).

**Answer:** a separate OAuth stack isn't needed. Better Auth's social providers plus `linkSocial({ provider, scopes })` can hold and refresh calendar tokens. Keep the calendar scopes **out of the sign-in request**. Ask for them only when the user clicks "Connect calendar", so sign-in never shows the sensitive-scope consent.

**Inference, design caveat:** a social account linked through `linkSocial` becomes a **sign-in method** for that user, because Better Auth's `account` rows are login identities. If a user connects a calendar on a different Google account (for example a family account), that account can now log into their Adulting account. If that's unwanted, register the calendar connections as distinct providers through the [Generic OAuth plugin](https://www.better-auth.com/docs/plugins/generic-oauth) (for example `providerId: "google-calendar"`). The alternative is a small dedicated `calendar_connection` table that Adulting owns, using Better Auth only for sign-in. This is an implementation-design choice, not a launch blocker.

## 4. Idempotency design (provider-neutral; inference from sections 1.5 and 2.5)

1. When the user clicks "Add to calendar", insert a `calendar_event_sync` row with a unique constraint on (appointment, connection, calendar). The row holds a pre-generated `sync_id` (UUID), status `pending`, and a null `provider_event_id`.
2. Call the provider with the idempotency key derived from `sync_id`: Google `id` = hyphenless lowercase UUID, Microsoft `transactionId` = `sync_id`.
3. On success, or on a Google 409, store `provider_event_id` and set status to `created`. On a 401 or invalid_grant error, set the connection to `needs_reconnect` and the sync row to `failed_auth`. On 429/5xx, set `retrying` with backoff.
4. The UI shows `created` / `failed` / `needs reconnect` per sync row. The spec requires that users can "clearly" see the outcome. The `.ics` download stays available as the fallback in every state.

## 5. Reconnection flow (inference)

- Connection states: `connected` → `needs_reconnect` (on refresh failure, revoked grant, or a missing granted scope) → reconnect via the same `linkSocial` call.
- Before showing the picker, check the scopes that were actually granted. Google allows partial grants, and Microsoft tenants can restrict consent.
- On disconnect, revoke the grant at the provider where possible and delete the stored tokens.

## 6. Spec wording the findings force

Proposed edits to section 8 and related sections:

1. **Scopes:** "Calendar connections request only the scopes needed to list the user's calendars and create events on a calendar they choose (Google: `calendar.calendarlist.readonly` + `calendar.events.owned`; Microsoft: `Calendars.ReadWrite` + `offline_access`). Calendar scopes are requested when the user connects a calendar, never at sign-in."
2. **Idempotency:** replace "avoid duplicate events on retries" with: "Each calendar write is recorded before it is sent and carries a stable idempotency key (Google client-supplied event ID; Microsoft `transactionId`), so retries never create a second event."
3. **Launch prerequisites (new):**
   - "Before public launch: a public homepage and privacy policy on a Search-Console-verified domain."
   - "Google OAuth app verification for sensitive Calendar scopes, completed, with the Google project in Production status."
   - "The Microsoft app registered in an Entra tenant as multitenant + personal accounts."
   - "Publisher verification completed, or the limitation for work/school accounts accepted."
4. **Token handling:**
   - "Provider tokens are stored server-side, encrypted at rest (`encryptOAuthTokens`)."
   - "Rotated refresh tokens are persisted on every refresh."
   - "Revoked or expired connections show a reconnect prompt, and `.ics` remains available."
5. **Open question the spec is silent on:** whether edits to or cancellation of an Adulting appointment should update or delete the provider event. The recommended scopes permit this.
6. **Auth:** the spec says "no specific authentication provider has been approved yet". The calendar connection must work for users who sign in with email/password too, so it must not assume social sign-in.

## Sources

- Google: [Calendar API scopes](https://developers.google.com/workspace/calendar/api/auth), [events.insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), [calendarList.list](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list), [Calendar API errors](https://developers.google.com/workspace/calendar/api/guides/errors), [OAuth scopes reference](https://developers.google.com/identity/protocols/oauth2/scopes), [Sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), [Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification), [Verification FAQ](https://support.google.com/cloud/answer/13463817?hl=en), [When verification is not needed](https://support.google.com/cloud/answer/13464323?hl=en), [Unverified apps](https://support.google.com/cloud/answer/7454865), [OAuth 2.0 overview](https://developers.google.com/identity/protocols/oauth2)
- Microsoft: [Create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0), [List calendars](https://learn.microsoft.com/en-us/graph/api/user-list-calendars?view=graph-rest-1.0), [event resource](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0), [Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference), [Scopes and permissions](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc), [Refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens), [Supported account types](https://learn.microsoft.com/en-us/entra/identity-platform/supported-accounts-validation), [Publisher verification](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview), [Configure user consent](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent)
- Better Auth: [Google provider](https://www.better-auth.com/docs/authentication/google), [Microsoft provider](https://www.better-auth.com/docs/authentication/microsoft), [OAuth concepts](https://www.better-auth.com/docs/concepts/oauth), [Users & accounts](https://www.better-auth.com/docs/concepts/users-accounts), [Database](https://www.better-auth.com/docs/concepts/database), [Options reference](https://www.better-auth.com/docs/reference/options), [Generic OAuth plugin](https://www.better-auth.com/docs/plugins/generic-oauth), [`microsoft-entra-id.ts` source](https://github.com/better-auth/better-auth/blob/main/packages/core/src/social-providers/microsoft-entra-id.ts)
