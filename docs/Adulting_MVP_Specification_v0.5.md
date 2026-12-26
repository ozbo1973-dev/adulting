# Adulting — MVP Specification

**Version:** 0.5  
**Date:** October 12, 2026  
**Status:** Decisions locked; ready to slice into build tickets  
**Supersedes:** v0.4 (`docs/initial/Adulting_MVP_Specification_v0.4.md`)  
**MVP platform:** Web application; mobile application planned for a later release

Terms in **bold** are defined in `GLOSSARY.md`; use them as written. Decisions trace to the wayfinder map [Adulting MVP spec v0.5](https://github.com/ozbo1973-dev/adulting/issues/2).

## Project Summary

Adulting is a scalable personal-management application that helps users stay organized across important parts of adult life. Over time, it will support finances, vehicle maintenance, home maintenance, medical-related maintenance, and additional personal responsibilities.

The initial release focuses on **Finances** and **Vehicles**, supported by **Reminders**, **Appointments**, and calendar export. Adulting is designed as a modular product so new areas can be introduced without rebuilding the core application. Users begin with a fresh account and enter their own information; the application must not depend on the sample budget spreadsheet or its specific categories.

## Project MVP

Deliver a responsive, secure **Next.js web application** with these capabilities:

- **User accounts:** Sign in with email + password, Google or Microsoft; manage a profile and preferences; keep each user's records private.
- **Finance management:** One **Budget** per user with **Collections** of **Accounts**; track income and expenses (cash basis), **Balance Snapshots**, debt, investments, retirement, annual changes, and optional **Baselines** for up to 3 past years.
- **Vehicle management:** Record **Vehicles**, **Maintenance Items**, **Service Records**, **Mileage Readings**, and related **Appointments**.
- **Reminders:** Notify users in the application and by email about due dates, maintenance and appointments.
- **Calendars:** `.ics` downloads for every Appointment at launch; Google Calendar and Microsoft Outlook connections built in the MVP and switched on when each is ready.
- **Usable overview:** Show upcoming tasks, financial highlights, and actionable reminders in a unified dashboard.

The MVP must be structured for future modules and a React Native mobile application, but **the mobile app is not part of the initial release**. Financial records, transactions, balances, and service histories are entered manually; direct bank syncing and spreadsheet migration are not required.

## Project Stack

| Area                 | Technology                                                             | Purpose                                                                    |
| -------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Web application      | **Next.js (App Router) + TypeScript**                                  | Primary responsive web experience.                                         |
| UI                   | **Tailwind CSS + shadcn/ui**                                           | Components and styling through semantic theme tokens.                      |
| API                  | **Hono within Next.js**, Node.js runtime                               | Modular, reusable endpoints for web and future mobile clients (`/api/v1`). |
| Shared API contracts | **Hono RPC / typed client**                                            | Type-safe communication without duplicating API definitions.               |
| Authentication       | **Better Auth** (Drizzle adapter, `@better-auth/expo` later)           | Sessions for web now and mobile later; also holds calendar OAuth tokens.   |
| Database             | **Neon PostgreSQL** (Free plan at launch)                              | Private financial, vehicle, calendar and notification data.                |
| Database management  | **Drizzle ORM + Drizzle Kit**                                          | Schema, data access and migrations.                                        |
| Validation           | **Zod**                                                                | Forms and API requests.                                                    |
| Repository           | **pnpm Workspaces monorepo**; Turborepo optional                       | Apps and shared packages.                                                  |
| Testing              | **Vitest**; integration and critical user-flow tests                   | Calculations, permissions, API behaviour, core workflows.                  |
| Email                | **Resend**                                                             | Reminder and account emails.                                               |
| Hosting              | **Vercel Hobby** at launch; **Pro** once commercial                    | Single web/API deployment.                                                 |
| Scheduling           | **Upstash QStash** (Hobby) / **Vercel Cron** (Pro)                     | 15-minute reminder sweep trigger.                                          |
| Calendars            | **`.ics`** export; **Google Calendar + Microsoft Outlook** connections | Create user-selected calendar events.                                      |
| AI — Optional        | **OpenRouter**                                                         | Specifically approved AI-assisted experiences.                             |
| Mobile — Future      | **React Native + Expo + TypeScript**                                   | iOS and Android on the existing API and contracts.                         |

**Architecture direction:** Keep Hono integrated with the Next.js application; do not deploy a separate API service. Better Auth is served by Hono at `/api/auth/*`; `/api/v1/*` is protected by session middleware. Group business rules by module instead of placing them inside page components or individual API handlers. The database and provider credentials remain accessible only to server-side services. The web app and future Expo app use the same versioned API.

**Monorepo organization:**

```text
adulting/
  apps/
    web/                 # Next.js MVP
    mobile/              # Future Expo application; not built in MVP
  packages/
    api/                 # Hono API definitions, contracts and auth instance
    database/            # Drizzle database schema and access
    validation/          # Shared Zod validation schemas
    shared/              # Shared types, rules, and utilities
```

## Features

### 1. Account Setup, Sign-in and Dashboard — MVP

- **Sign-in methods:** email + password, Sign in with Google, Sign in with Microsoft (basic profile/email scopes only). Magic link is deferred.
- **Email verification:** email + password users must verify their email before using the app; Google/Microsoft sign-ins count as verified.
- **Passwords:** minimum 12 characters, no composition rules; reset by emailed link.
- **Linking:** a Google/Microsoft sign-in whose verified email matches an existing user links to that user automatically. Users can link and unlink sign-in methods in settings but cannot remove their last one.
- **Connected Accounts:** settings shows one list of **Connected Accounts**, labelling each one's uses (sign-in, calendar). A Google/Microsoft account connected for calendars also becomes a sign-in method; disconnecting it removes both uses.
- **Profile and preferences:** time zone, notification preferences, due-soon windows (Feature 7), date-based reminder send time and default appointment reminders (Feature 9), default calendar (Feature 8).
- **Dashboard:** financial highlights, Vehicles with Due Soon and Overdue Maintenance Items, upcoming Appointments, stale-mileage prompts, and unread Reminders.
- **Privacy:** all data scoped to the authenticated user; permissions designed to support future sharing without implementing household collaboration.
- **Better Auth configuration:** database-backed rate limiting; auth emails sent via Resend without awaiting (Vercel `waitUntil`); OAuth tokens encrypted at rest; versions pinned.

### 2. Finance: Budget, Collections and Monthly Summary — MVP

- **Budget:** one per user, holding its **Categories**, **Budget Months** and **Collections**.
- **Collections:** named groups of Accounts (e.g. "Personal", "Rental property"). Every Account belongs to exactly one Collection. The budget view is the sum of all Collections and can be filtered to one.
- **Accounts:** a user-chosen name (e.g. "Wells Fargo Joint", "Joint Citi Card") plus one type:
  - Cash: Checking, Savings, Cash
  - Liabilities: Credit Card, Loan, Mortgage, Other liability
  - Assets: Property, Investment, Retirement, Insurance, Other asset
- **Categories:** user-defined income and expense Categories at budget level; no default categories.
- **Budget Months:** each month holds its own copy of Categories and planned amounts; a new month starts as a copy of the latest one. Editing a past month affects only that month. Users can view any historical month.
- **Monthly figures** (for the whole budget or one Collection):
  - Planned vs actual income and expenses, with per-Category differences.
  - **Starting balance** = latest Balance Snapshots of in-view cash Accounts on or before the 1st; falls back to the prior month's ending balance. Calculated, not editable; prompt for a snapshot when none exists.
  - **Ending balance** = start + income − expenses ± net Transfers.
  - **Monthly savings/change** = income − expenses.

Basis: [ADR 0001 — cash-basis budget with snapshot balances](adr/0001-cash-basis-budget-with-snapshot-balances.md); how the starting balance falls back: [ADR 0003 — starting balance carries forward from the latest snapshot](adr/0003-starting-balance-carries-forward-from-the-latest-snapshot.md).

### 3. Finance: Transactions and Transfers — MVP

- **Transactions** are cash basis: income received into, or an expense paid out of, a cash Account, counted when the cash moves.
  - Fields: date, amount, description, exactly one Category (no splits in MVP), and a required cash-type Account (Collection derived from it).
  - Paying a card or loan is an expense, optionally linked to the liability Account. Card purchases are not recorded.
- **Transfers** are a separate entry type: from a cash Account to any Account, with amount and date. Never income or expense, and never changes balances. A Transfer across Collections shows as a transfer in/out line in a single-Collection view and nets out in the combined view.
- Add, edit, delete, filter and search Transactions and Transfers; monthly actuals update from recorded Transactions.

### 4. Finance: Balances, Debt and Net Worth — MVP

- **Balance Snapshots** are the only source of Account balances and net worth: a user-entered balance for an Account as of any date, at any frequency.
- Liability balances are entered as positive amounts owed and subtracted in net worth; a decrease reads as "paid down".
- A period's balance is the Account's latest snapshot on or before the period's end; with no new snapshot the last one carries forward with zero change.
- Show assets, debt and estimated net worth, and changes between snapshots, based only on user-entered data.

### 5. Finance: Retirement and Investments — MVP

- A view over Investment, Retirement and Insurance Accounts (no duplicate records), showing balances and totals by type.
- Show changes between snapshots without implying live market prices or brokerage connectivity.

### 6. Finance: Year Totals, Trends and Baseline — MVP

- **Per-Account annual change** = the year's last snapshot − the prior year's last snapshot; falls back to the **Baseline** balance, then to the year's first snapshot.
- **Per-Category** = actual vs planned summed over the year.
- **Cash flow** (income, expenses, savings) and **balance movements** (by Account, by type, net worth) are separate sections, never combined.
- **Year labels** show the months covered when partial, e.g. "2026 (Oct–Dec)".

**Baseline** (optional, up to 3, one per full calendar year, consecutive): see [A Household can enter a Baseline for up to 3 past years](https://github.com/ozbo1973-dev/adulting/issues/265).

- Each covers one full calendar year before the user's first Budget Month.
- **Balances:** a closing balance per Account as of **Dec 31** of that year, stored as Balance Snapshots tagged as Baseline. Accounts opened during the following year either have no Baseline balance (change measured from the year's first snapshot) or a Baseline balance of 0 (change measured from zero).
- **Cash flow:** one total income and one total expenses for the Baseline year, budget-wide only. No per-Category or monthly breakdown; single-Collection views show no Baseline income/expense comparison.
- **Mid-year start:** a user starting in, say, October 2026 has a 2025 Baseline; the first Adulting year shows as "2026 (Oct–Dec)" with no pre-start figures, while per-Account changes still use the Dec 31 2025 balances.
- **Overlap:** Baseline years end before the first Budget Month's year; a gap year is allowed. Creating a Budget Month in or before a Baseline year removes those Baselines after a confirmation; their Dec 31 balances stay as ordinary Balance Snapshots.
- **Comparisons:** Baseline years appear in the Year Totals selector as "2024 (Baseline)", each compared with the Baseline year before it (cash flow and balances, no categories). The Budget's first year compares with the newest Baseline only when it is the year just before.
- **Labelling:** Baseline figures are marked "Baseline (entered by you)" wherever they appear, with a note that they weren't calculated from Transactions.
- **Onboarding:** an optional, skippable step, editable later. Without a Baseline, Year Totals shows Adulting years with no comparison column and a dismissible "Add a Baseline" prompt.

### 7. Vehicle Profiles and Maintenance — MVP

- **Vehicles:** identifying details, purchase or ownership information as available, and Mileage Readings. A Vehicle can be archived: history kept, Reminders stopped, hidden from the dashboard.
- **Maintenance Items:** something kept up with for a Vehicle, mechanical work or a paperwork renewal, with a date interval, a mileage interval, both, or a single one-time due point.
  - **Repeat from completion** (default): next due = service date + date interval and service mileage + mileage interval.
  - **Repeat on a fixed date** (registration, annual inspections): next due date = previous due date + interval, however early or late completed. Date interval only.
  - **One-time:** no interval; marked done on completion and not repeated.
  - **Manual override:** intervals editable any time; the next due date/mileage can be set directly, overriding the calculation until the item is next completed.
- **Suggested starting list** when adding a Vehicle: common items with typical, editable intervals (oil change, tire rotation, filters, brake inspection). Nothing is added unless ticked, except **Registration renewal**, which is pre-ticked, asks for the current expiry date, and repeats yearly on a fixed date (can be unticked or changed).
- **Due rule:** an item with both intervals is due at whichever limit is reached first. **Due Soon** within the user's window (default 30 days or 500 miles, account-wide preferences); **Overdue** once either limit passes.
- **Service Records:** date, mileage, cost, notes and shop. One Service Record may complete several Maintenance Items or none (one-off repair). Renewals are logged as Service Records with the fee as cost.
- **Mileage:** dated Mileage Readings; a Service Record's mileage counts as one. Mileage-based due points use the latest reading only (no projection). If the latest reading is more than 30 days old, show an in-app "Mileage last updated N days ago" prompt with quick update (not emailed).
- Show service history and Due Soon / Overdue items on Vehicle pages and the dashboard.

### 8. Appointments and Calendars — MVP

- **Appointments:** title, date, time, location and notes; optionally linked to a Vehicle or Maintenance Item. Designed for future home, medical and other modules without implementing them.
- **From maintenance:** "Schedule" on a Maintenance Item creates a linked Appointment. When the Appointment is done, the user is prompted to log a prefilled Service Record; never automatic.
- **`.ics`:** every Appointment offers an `.ics` download regardless of connections. It is a one-off copy that later edits don't update. **This is the only calendar feature required at launch.**
- **Connected calendars** (built in the MVP, each switched off until ready; neither blocks launch; described to users as available when enabled):
  - **Outlook:** personal Microsoft accounts only; switched on once working. Scopes `Calendars.ReadWrite` + `offline_access`. Entra app registered multitenant + personal accounts; work/school accounts follow publisher verification post-launch.
  - **Google:** switched on once Google sensitive-scope verification passes. Scopes `calendar.calendarlist.readonly` + `calendar.events.owned`. No closed beta.
  - Calendar scopes are requested at "Connect calendar", never at sign-in, via Better Auth `linkSocial`.
  - **Owned calendars only**; no shared calendars.
  - **Only Appointments** become calendar events; maintenance due dates and Reminders do not.
  - **Choosing a calendar:** a default calendar in settings; on each Appointment an "Add to calendar" toggle (on by default when a calendar is connected) with a per-appointment calendar choice; at most one connected calendar per Appointment.
  - **Lifecycle:** editing an Appointment updates its event; cancelling or deleting it deletes the event. One-way only: changes made in Google/Outlook are not pulled back.
  - **Duplicates:** each calendar write is recorded before the provider call, with a stable idempotency key (Google client-supplied event `id`; Microsoft `transactionId`); a Google 409 on retry counts as success.
  - **Status and failures:** each Appointment shows added / failed / reconnect needed, with retry. A revoked or expired connection raises an in-app reconnect prompt, with `.ics` offered meanwhile. Disconnecting leaves already-created events in place.
  - **Tokens:** stored server-side, encrypted at rest; rotated refresh tokens saved on every refresh; granted scopes checked after consent.

### 9. Notifications and Reminders — MVP

- **Reminders** are delivered in-app and by Resend email, per user preferences.
- **What sends Reminders:**
  - Each Maintenance Item: one on becoming Due Soon and one on becoming Overdue; no repeats (the dashboard keeps showing Overdue items). Mileage-based state changes, and their Reminders, happen only when a new reading is entered.
  - Each Appointment: default 1 day before and 2 hours before; each can be changed or removed per Appointment and in the user's defaults.
  - Each finance **Due Date**: user-defined, with a title, date, optional amount and Account, and an optional monthly or yearly repeat. One Reminder per occurrence, 3 days before by default (changeable per Due Date). A Due Date is a Reminder source; marking one of its dates paid offers a prefilled Transaction, which the user saves (linked to that date) or skips, and it never records one itself (ADR 0005).
- **Timing:** date-based Reminders (maintenance and finance due dates) are sent at **8:00 am in the user's time zone**, adjustable in preferences.
- **Scheduling:** computed on write and stored as one delivery row per intended send; a server-side sweep every **15 minutes** sends due rows, so Reminders may arrive up to ~15 minutes late. Duplicates prevented by unique delivery keys, an atomic `SKIP LOCKED` claim and Resend idempotency keys. Missed sweeps catch up.
- **Stale Reminders:** more than 24 hours late (e.g. after an outage), the email is skipped but the in-app notification is still created.

### 10. API, Validation, Security, and Reliability — MVP

- Use **Hono** as the shared API layer for finance, vehicles, calendar, and notification operations while retaining Next.js for the web interface.
- Use **Hono RPC** and shared TypeScript contracts to prepare for the future Expo client.
- Use **Zod** validation for all important user input and API requests, with consistent, understandable error messages.
- Enforce authentication and resource-level authorization on the server for every private record; never rely on client-side filtering or `proxy.ts` cookie checks for security.
- Separate financial calculations and maintenance rules into reusable services so results are consistent across API consumers.
- Maintain API versioning, basic safe logging, clear error handling, and appropriate protection for sensitive or high-volume endpoints.
- Use **Vitest** for unit tests (especially finance calculations, Baseline fallbacks and maintenance due rules), endpoint tests (valid/invalid requests and unauthorized access), and integration tests for critical Neon/Drizzle workflows. Add automated coverage of essential end-to-end journeys before launch.

### 11. UI and Theming — MVP

- **Tailwind CSS + shadcn/ui.** All colours, radii and fonts come from semantic CSS-variable tokens (e.g. `--background`, `--primary`, `--radius`) exposed through Tailwind's theme config. Components use semantic utilities, never raw palette values or hex codes.
- Light and dark themes are token sets; changing a theme changes token values only. shadcn components are customized through tokens and variants.
- Visual design (brand, palette, layouts) is decided against working screens, not in this spec.

### 12. AI Opportunities — Optional / Controlled MVP Experiment

Unchanged from v0.4:

- Keep the application ready for **OpenRouter** integrations, with credentials and provider calls handled server-side.
- Potential initial experiments: plain-language budget summaries, suggestions for transaction categories, and explanations of upcoming maintenance tasks.
- AI suggestions must be reviewable; AI must **not** silently modify financial records, perform transactions, or create calendar events on a user's behalf.
- AI is not a launch dependency. Defer autonomous agents, advanced orchestration, and high-cost background analysis until a clear use case is validated.

### 13. Future Expansion — Not in MVP

- **React Native + Expo mobile apps**, consuming the existing Hono API, shared contracts and Better Auth (`@better-auth/expo`).
- Home maintenance, medical-related maintenance, and additional personal-management sections.
- Bank/brokerage connections, spreadsheet import, advanced reporting, collaborative/shared household workflows, and richer AI agents.
- Two-factor authentication; magic-link sign-in.
- Microsoft work/school calendar accounts (after publisher verification) and shared calendars.
- Split Transactions; mileage projection.
- Separate API deployment, external-developer API documentation, or OpenAPI publication if later required.

## Launch Prerequisites

- Production domain with a public homepage and privacy policy.
- Vercel Hobby project, Neon Free database, Upstash QStash schedule (15-minute tick) and Resend sending domain configured.
- Google and Microsoft OAuth app registrations for sign-in (Entra app registered multitenant + personal accounts, in an Entra tenant).
- **Not launch blockers:** Google sensitive-scope verification (start preparing early: Search Console domain verification, consent screen, scope justifications, demo video) and Outlook calendar enablement.
- Move to Vercel Pro + Vercel Cron before Adulting becomes commercial (paid users, ads or business use).

## Delivery Principles

- Keep the MVP focused on a polished, usable web experience for **Finance + Vehicles**.
- Start users with a blank, customizable setup rather than importing the reference spreadsheet.
- Use the spreadsheet's five functional areas as product guidance, not as a fixed database schema or default categories.
- Design reusable APIs and packages now; **do not build the Expo app or a separate backend service during MVP**.
- Favor data privacy, understandable calculations, clear due dates, reliable reminders, and tested workflows over premature feature expansion.

## Version 0.5 Decisions

1. **Finance model:** one Budget with Collections of named, typed Accounts; cash-basis Transactions on cash Accounts only; Transfers separate; balances only from Balance Snapshots (liabilities positive); per-month plan copies; year totals keep cash flow and balance movement apart ([ADR 0001](adr/0001-cash-basis-budget-with-snapshot-balances.md)).
2. **Baseline:** up to 3 optional past calendar years, consecutive, each a full year; Dec 31 closing balances as Baseline-tagged snapshots plus two budget-wide income/expense totals per year; always labelled as user-entered; never overlap Budget Months.
3. **Vehicle maintenance:** Maintenance Items repeat from completion or on a fixed date (yearly registration pre-ticked); whichever limit first; latest Mileage Reading only; one Due Soon and one Overdue Reminder per item.
4. **Sign-in:** Better Auth with email + password (verified, 12+ characters), Google and Microsoft; same-email auto-linking; calendar connections double as sign-in.
5. **Hosting and Reminders:** Vercel Hobby + QStash at launch (Pro + Cron once commercial); Neon Free; up to ~15 minutes late; date-based Reminders at 8:00 local; Appointments 1 day + 2 hours before.
6. **Calendars:** `.ics` is the only launch requirement; Google and Outlook connections built in the MVP and switched on when ready.
7. **UI:** Tailwind + shadcn/ui through semantic theme tokens.
8. **Finance Due Dates:** user-defined Reminder sources (3 days before by default), never Transactions.
