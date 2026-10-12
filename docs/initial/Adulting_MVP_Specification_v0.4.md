# Adulting — MVP Specification

**Version:** 0.4  
**Date:** October 11, 2026  
**Status:** Initial product specification for AI-assisted development  
**MVP platform:** Web application; mobile application planned for a later release

## Project Summary

Adulting is a scalable personal-management application that helps users stay organized across important parts of adult life. Over time, it will support finances, vehicle maintenance, home maintenance, medical-related maintenance, and additional personal responsibilities.

The initial release focuses on **Finances** and **Vehicles**, supported by reminders, appointment scheduling, and calendar connections. Adulting should be designed as a modular product so new areas can be introduced without rebuilding the core application. Users begin with a fresh account and enter their own information; the application must not depend on the sample budget spreadsheet or its specific categories.

## Project MVP

Deliver a responsive, secure **Next.js web application** with these capabilities:

- **User accounts:** Sign in, manage a profile and preferences, and keep each user's records private.
- **Finance management:** Create a budget, group financial accounts into distinct collections under that budget, track income, expenses, balances, debt, investments, retirement, and annual changes.
- **Vehicle management:** Record vehicles, maintenance history, upcoming service needs, and related appointments.
- **Reminders:** Notify users in the application and by email about important due dates and scheduled maintenance.
- **Calendars:** Connect Google Calendar or Microsoft Outlook Calendar to create events from Adulting; offer `.ics` event downloads for other calendar providers.
- **Usable overview:** Show upcoming tasks, financial highlights, and actionable reminders in a unified dashboard.

The MVP must be structured for future modules and a React Native mobile application, but **the mobile app is not part of the initial release**. Financial records, transactions, balances, and service histories are entered manually in the MVP; direct bank syncing and spreadsheet migration are not required.

## Project Stack

| Area | Recommended technology | Purpose |
| --- | --- | --- |
| Web application — MVP | **Next.js (App Router) + TypeScript** | Primary responsive web experience. |
| API — MVP | **Hono within Next.js**, using the Node.js runtime | Modular, reusable endpoints for web and future mobile clients; start with one web/API deployment. |
| Shared API contracts — MVP | **Hono RPC / typed client** | Type-safe communication across applications without duplicating API definitions. |
| Database — MVP | **Neon PostgreSQL** | Store private financial, vehicle, calendar, and notification data. |
| Database management — MVP | **Drizzle ORM + Drizzle Kit** | Consistent data access, database schema management, and migrations. |
| Validation — MVP | **Zod** | Validate forms and API requests; reuse safe schemas where useful. |
| Repository — MVP | **pnpm Workspaces monorepo**; Turborepo optional | Organize apps and shared packages for future expansion. |
| Testing — MVP | **Vitest**; integration and critical user-flow testing | Verify calculations, permissions, API behavior, and core workflows. |
| Email — MVP | **Resend** | Deliver email reminders and notifications. |
| Calendars — MVP | **Google Calendar + Microsoft Outlook integrations**, plus `.ics` export | Create user-selected calendar events. |
| AI — Optional | **OpenRouter** | Enable specifically approved AI-assisted experiences without locking the product to one model. |
| Mobile — Future | **React Native + Expo + TypeScript** | Build iOS and Android applications on the existing API and shared contracts. |

**Architecture direction:** Keep Hono integrated with the Next.js application for the MVP; do not deploy a separate API service yet. Group business rules by module instead of placing them inside page components or individual API handlers. The database and provider credentials remain accessible only to server-side services. The web app and future Expo app use the same versioned API (for example, `/api/v1`).

**Monorepo organization:**

```text
adulting/
  apps/
    web/                 # Next.js MVP
    mobile/              # Future Expo application; not built in MVP
  packages/
    api/                 # Hono API definitions and contracts
    database/            # Drizzle database schema and access
    validation/          # Shared Zod validation schemas
    shared/              # Shared types, rules, and utilities
```

The future mobile application must be able to authenticate securely and use the API without relying on browser-only sessions. Choose and document an authentication solution during implementation; no specific authentication provider has been approved yet.

## Features

### 1. Account Setup and Dashboard — MVP

- Support secure account creation/sign-in, profile settings, time zone, and notification preferences.
- Present a single overview of the user's financial status, vehicles, approaching due dates, and upcoming appointments.
- Keep all data scoped to the authenticated user; design permissions to support future sharing without implementing household collaboration in the MVP.

### 2. Finance: Monthly Budget Summary — MVP

*Based on the spreadsheet's **Summary** area.*

- Create a budget with customizable income and expense categories and planned amounts.
- Support **separate collections of financial accounts under one budget**. Each collection retains its own accounts while contributing to the overall budget view.
- Display planned versus actual income and expenses, category differences, starting and ending balances, and monthly savings/change where data permits.
- Allow users to choose a budget month and view historical months without overwriting prior entries.

### 3. Finance: Transactions — MVP

*Based on the **Transactions** area.*

- Add, edit, delete, and categorize income and expense transactions.
- Record date, amount, description, category, and associated account/collection as applicable.
- Filter and search transactions; update monthly budget actuals from recorded entries.
- Use clear handling of transfers to prevent double-counting income or expenses.

### 4. Finance: Debt and Account Balances — MVP

*Based on **Debt v Amount**.*

- Register assets, liabilities, and their accounts, including current balances and balance dates.
- Record periodic balance snapshots and show changes over time.
- Provide an overall asset, debt, and estimated net-worth view based only on user-entered data; keep debt balances distinct from spending transactions.

### 5. Finance: Retirement and Investments — MVP

*Based on **Retirement v Invest**.*

- Track user-entered retirement, investment, and applicable insurance-related account values.
- Categorize account types and display balances and totals by type.
- Show changes between recorded snapshots without implying live market prices or brokerage connectivity.

### 6. Finance: Year Totals and Trends — MVP

*Based on **Year totals**.*

- Summarize annual income, expenses, and account-balance movements using available records.
- Compare years and show per-account or per-category changes where supported by historical entries.
- Keep monthly transaction totals distinct from investment and debt balance changes to avoid misleading combined totals.

### 7. Vehicle Profiles and Maintenance — MVP

- Add and manage vehicles with identifying details, purchase or ownership information as available, and current mileage.
- Record completed maintenance, service dates, mileage, notes, and costs.
- Set upcoming maintenance based on dates and/or mileage; allow manual override of service intervals.
- Show service history and upcoming/overdue maintenance on vehicle pages and the main dashboard.

### 8. Appointments and Connected Calendars — MVP

- Create appointments associated with vehicles or other supported Adulting items, including title, date, time, location, and notes.
- Allow users to connect **Google Calendar** and/or **Microsoft Outlook Calendar**, select a connected calendar, and create events from within Adulting.
- Provide downloadable `.ics` invitations/events for calendars without a direct connection.
- Clearly display whether an event was created successfully; avoid duplicate events on retries. Calendar account connection, permissions, and reconnection must be handled securely.
- Design the appointment model for future home, medical, and other modules, without implementing those modules now.

### 9. Notifications and Reminders — MVP

- Deliver reminders through **in-app notifications and Resend email**.
- Cover planned maintenance, appointments, and user-defined financial due dates.
- Support basic notification preferences and reminder timing.
- Schedule notifications on the server so delivery does not depend on the user's browser being open; prevent duplicate sends.

### 10. API, Validation, Security, and Reliability — MVP

- Use **Hono** as the shared API layer for finance, vehicles, calendar, and notification operations while retaining Next.js for the web interface.
- Use **Hono RPC** and shared TypeScript contracts to prepare for the future Expo client.
- Use **Zod** validation for all important user input and API requests, with consistent, understandable error messages.
- Enforce authentication and resource-level authorization on the server for every private record; never rely on client-side filtering for security.
- Separate financial calculations and maintenance rules into reusable services so results are consistent across API consumers.
- Maintain API versioning, basic safe logging, clear error handling, and appropriate protection for sensitive or high-volume endpoints.
- Use **Vitest** for unit tests (especially finance calculations and maintenance rules), endpoint tests (valid/invalid requests and unauthorized access), and integration tests for critical Neon/Drizzle workflows. Add automated coverage of essential end-to-end journeys before launch.

### 11. AI Opportunities — Optional / Controlled MVP Experiment

- Keep the application ready for **OpenRouter** integrations, with credentials and provider calls handled server-side.
- Potential initial experiments: plain-language budget summaries, suggestions for transaction categories, and explanations of upcoming maintenance tasks.
- AI suggestions must be reviewable; AI must **not** silently modify financial records, perform transactions, or create calendar events on a user's behalf.
- AI is not a launch dependency. Defer autonomous agents, advanced orchestration, and high-cost background analysis until a clear use case is validated.

### 12. Future Expansion — Not in MVP

- **React Native + Expo mobile apps** for iOS and Android, consuming Adulting's existing Hono API and shared validation/contracts.
- Home maintenance, medical-related maintenance, and additional personal-management sections.
- Optional bank/brokerage connections, advanced reporting, collaborative/shared household workflows, and richer AI agents.
- Separate API deployment, external-developer API documentation, or OpenAPI publication if later required by scaling or integrations.

## Delivery Principles

- Keep the MVP focused on a polished, usable web experience for **Finance + Vehicles**.
- Start users with a blank, customizable setup rather than importing the reference spreadsheet by default.
- Use the spreadsheet's **five functional areas** as product guidance, not as a fixed database schema or default personal categories.
- Design reusable APIs and packages now; **do not build the Expo app or a separate backend service during MVP**.
- Favor data privacy, understandable calculations, clear due dates, reliable reminders, and tested workflows over premature feature expansion.

## Version 0.4 Decisions

1. **Hono is the official API framework for the MVP**, running within Next.js.
2. **React Native with Expo is the planned mobile platform**, to be developed after the web MVP.
3. **A pnpm-workspaces monorepo is the project structure from the start**, allowing the API, validations, and shared logic to be reused by web and future mobile apps.
4. **Neon, Drizzle, Zod, Vitest, Resend, connected Google/Outlook calendars, and `.ics` support** remain part of the approved MVP direction.

### Relevant Documentation

- Hono with Next.js: https://hono.dev/docs/getting-started/nextjs
- Hono RPC: https://hono.dev/docs/guides/rpc
- Expo monorepos: https://docs.expo.dev/guides/monorepos/
- Drizzle with Neon: https://orm.drizzle.team/docs/connect-neon
- Vitest: https://vitest.dev/
