# Adulting

A personal-management application that helps a user stay organized across areas of adult life, starting with Finances and Vehicles. See the [MVP specification](docs/Adulting_MVP_Specification_v0.5.md) and the [glossary](GLOSSARY.md).

## Layout

```text
apps/
  web/            Next.js (App Router) web app; mounts the API at /api/auth and /api/v1
packages/
  api/            Hono API (createApp), Better Auth instance (createAuth) and the typed RPC client (@adulting/api/client)
  database/       Drizzle schema, client and migrations
  validation/     Shared Zod schemas
  shared/         Shared types, rules and utilities
```

The API is not a separate service: Hono runs inside Next.js on the Node.js runtime (`apps/web/src/app/api/[...route]/route.ts`). The web app calls it through the Hono RPC client, so request and response types come from the route definitions.

Authentication is Better Auth (pinned version) on its Drizzle adapter, served by the same Hono app at `/api/auth/*`. Session middleware rejects every `/api/v1/*` request without a valid session, except the public `GET /api/v1/health`; that server-side check is the security boundary. Pages that need a user call `requireSession()` (`apps/web/src/server/session.ts`), which redirects signed-out visitors to `/sign-in`.

## Local setup

Requirements: Node.js 24+, pnpm 11 (`corepack enable`), and Docker for the local database.

```sh
pnpm install
cp .env.example .env
pnpm db:setup        # start local Postgres in Docker and apply migrations
pnpm dev             # http://localhost:3000
```

Signed out, `/` is the public homepage, linking to sign-in, sign-up and the privacy policy (`/privacy`); signed in, it is the dashboard. Sign up at `/sign-up`. Google and Microsoft sign-in buttons appear once their OAuth clients are set. Settings (`/settings`) edits your profile (name) and preferences (time zone, set from the browser's on first visit), lists Connected Accounts and lets you link and unlink sign-in methods, and, once `GOOGLE_CALENDAR_ENABLED` or `OUTLOOK_CALENDAR_ENABLED` is on, connects Google Calendar or Outlook calendars and picks a default calendar (until then it shows calendars as coming soon). Collections and accounts (`/finance/accounts`, linked from the dashboard) sets up the structure of your Budget: named Collections, each holding typed Accounts. Each Account's page (`/finance/accounts/<id>`) shows its latest balance and records Balance Snapshots, a balance as of any date; a liability's is the positive amount owed. Budget (`/finance/budget`) plans each month: add income and expense Categories (`/finance/categories`), start your first Budget Month and set a planned amount per Category; each new month starts as a copy of the latest, and changing one month's plan leaves the others as they were. Without a `RESEND_API_KEY`, auth emails (verification, password reset) are printed to the dev server's console; open the link from there. The dashboard at `/` shows whether the API can reach the database (`GET /api/v1/health`).

## Environment variables

One `.env` at the repo root is read by both the web app and Drizzle Kit. In production the values live in the Vercel project's environment variables; Neon and QStash are connected through the Vercel Marketplace, which sets their variables.

| Variable                     | Required | Description                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | Yes      | Postgres connection string (`postgres://` or `postgresql://`). Locally, the Docker database in `.env.example`; in production, the Neon pooled URL.                                                                                                                                                                                                                                        |
| `DATABASE_URL_UNPOOLED`      | No       | Neon's direct (non-pooled) URL, set by the Neon integration. Migrations use it when set, otherwise `DATABASE_URL`. Leave unset locally.                                                                                                                                                                                                                                                   |
| `BETTER_AUTH_SECRET`         | Yes      | Signs sessions and tokens; at least 32 characters (`openssl rand -base64 32`). Use a different value per environment (local, Preview, Production).                                                                                                                                                                                                                                        |
| `BETTER_AUTH_URL`            | Yes*     | The app's public origin, used in emailed links. Locally `http://localhost:3000`; in production, the real domain. *Leave unset in Vercel Preview: it falls back to the branch URL (`VERCEL_BRANCH_URL`, else `VERCEL_URL`), and the deployment's own URL is trusted too.                                                                                                                   |
| `RESEND_API_KEY`             | No       | Resend API key for sending email. Leave blank locally to print emails to the console instead. Required in production.                                                                                                                                                                                                                                                                     |
| `EMAIL_FROM`                 | With key | Sender for Resend email, e.g. `Adulting <hello@your-domain>`; must be on a verified Resend domain. Required when `RESEND_API_KEY` is set.                                                                                                                                                                                                                                                 |
| `QSTASH_URL`                 | Later    | QStash regional API endpoint. Locally, use the values printed by the QStash dev server (`npx @upstash/qstash-cli dev`), not production's.                                                                                                                                                                                                                                                 |
| `QSTASH_TOKEN`               | Later    | QStash token for publishing messages and creating schedules.                                                                                                                                                                                                                                                                                                                              |
| `QSTASH_CURRENT_SIGNING_KEY` | Prod     | Verifies that the reminder sweep's requests came from QStash. Set with the next key; until both are set, `POST /api/v1/reminder-sweep` answers 503. Leave blank locally and use `pnpm reminders:sweep`: the dev server's keys are refused.                                                                                                                                                |
| `QSTASH_NEXT_SIGNING_KEY`    | With key | Next QStash signing key, used during key rotation.                                                                                                                                                                                                                                                                                                                                        |
| `GOOGLE_CLIENT_ID`           | No       | Google OAuth client ID. Set with its secret to offer Sign in with Google; leave both blank to hide it. Redirect URI: `<origin>/api/auth/callback/google`.                                                                                                                                                                                                                                 |
| `GOOGLE_CLIENT_SECRET`       | With ID  | Google OAuth client secret.                                                                                                                                                                                                                                                                                                                                                               |
| `GOOGLE_CALENDAR_ENABLED`    | No       | `true` switches on Connect Google Calendar in Settings and `/api/v1/calendars`; blank or `false` shows it as coming soon. Needs the Google client, with the Google Calendar API enabled and the `calendar.calendarlist.readonly` and `calendar.events.owned` scopes on its consent screen. Switch on in production once Google's sensitive-scope verification passes.                     |
| `MICROSOFT_CLIENT_ID`        | No       | Microsoft Entra Application (client) ID (multitenant + personal accounts). Set with its secret to offer Sign in with Microsoft. Redirect URI: `<origin>/api/auth/callback/microsoft`.                                                                                                                                                                                                     |
| `MICROSOFT_CLIENT_SECRET`    | With ID  | Microsoft Entra client secret **Value** (not the Secret ID). Expires; renew before the expiry date.                                                                                                                                                                                                                                                                                       |
| `OUTLOOK_CALENDAR_ENABLED`   | No       | `true` switches on Connect Outlook calendar in Settings and `/api/v1/calendars`, for personal Microsoft accounts only (work and school ones are refused); blank or `false` leaves it off. Needs the Microsoft client, with the delegated Microsoft Graph `Calendars.ReadWrite` and `offline_access` permissions added to the Entra app. Switch on in production once it works end to end. |

"Later" variables are provisioned but not yet read by the app; they become required when the feature that uses them ships.

### Reminder sweep

Reminders are sent by a sweep that QStash calls every 15 minutes, so they can arrive up to about 15 minutes late. In production, create a QStash schedule (cron `*/15 * * * *`) that POSTs to `<origin>/api/v1/reminder-sweep`, and set both signing keys. A sweep sends everything due, however long ago, so a missed run is caught up by the next. Appointment Reminders go out at their offsets before it; a Maintenance Item reminds once on becoming Due Soon and once on becoming Overdue, at the user's send time (08:00 in their time zone until set) for its due date, or by the next sweep when a new Mileage Reading or Service Record makes it due by mileage; a finance Due Date reminds once each time it falls due, its days before (3 until changed) at that send time, and sending one schedules the next; without Autopay, it also sends one Overdue Reminder the day after each date at that send time, unless the date is marked paid (or Autopay turned on) by then; with Autopay, it instead sends one on each date at that send time asking for it to be marked paid, so its Transaction can be recorded, unless it already is (with no days before, that one is the only Reminder for the date). Each Reminder is also emailed through Resend, unless the user turned that kind of Reminder email off in Settings; one more than 24 hours late is shown in the app only. A failed email is retried by later sweeps, and Resend idempotency keys (from the delivery key) keep a retry to one email. Locally, run `pnpm reminders:sweep` to sweep once; it emails through Resend when `RESEND_API_KEY` is set, so leave it blank to print the emails instead. A printed email isn't taken as sent: each sweep prints it again, and it's emailed once a key is set unless it's more than 24 hours late by then. The emails link to `BETTER_AUTH_URL` (`http://localhost:3000` unless set).

## Scripts

| Command                  | What it does                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `pnpm dev`               | Run the web app and API locally                                                                          |
| `pnpm build`             | Production build of the web app                                                                          |
| `pnpm typecheck`         | Type-check every package                                                                                 |
| `pnpm lint`              | ESLint across the repo                                                                                   |
| `pnpm test`              | Vitest across the repo (database tests use in-memory PGlite)                                             |
| `pnpm db:setup`          | `db:up` then `db:migrate`                                                                                |
| `pnpm db:up` / `db:down` | Start / stop the local Postgres container                                                                |
| `pnpm db:generate`       | Generate a migration from schema changes (`--name <slug>` names it)                                      |
| `pnpm db:migrate`        | Apply migrations to `DATABASE_URL_UNPOOLED`, else `DATABASE_URL`                                         |
| `pnpm db:seed`           | Reset the dev demo user and its demo data (see below)                                                    |
| `pnpm reminders:sweep`   | Run the reminder sweep once against `DATABASE_URL`, sending the Reminders that are due and emailing them |
| `pnpm format`            | Format the repo with Prettier                                                                            |
| `pnpm format:check`      | Check formatting without writing; CI runs this                                                           |

## CI

`.github/workflows/ci.yml` runs on every push to a PR, including the release PR into `main`, but not on the push to `main` that merging makes. It lints the workflows with [actionlint](https://github.com/rhysd/actionlint) and checks formatting, types and lint, then runs the unit tests (`check`) and the e2e tests (`e2e`).

A PR into `develop` or `main` that changes only docs or agent files skips the unit and e2e tests: Markdown anywhere, `docs/`, `.agents/`, the agent workflow (`.github/workflows/agent.yml`) and its `agent-*` actions (CI runs neither, and actionlint checks the workflow on every PR), and `.claude/` apart from `.claude/hooks/`. The hooks and the `agent-report` action are code with their own tests, so a change to either runs everything. `scripts/docs-only.mjs` decides, from the PR's whole diff against its base. A PR into any other branch always runs everything, because changing its base later wouldn't start a new run.

## Demo data

`pnpm db:seed` gives a local database a ready-to-use demo user, so screens can be tried without entering data by hand. Sign in with:

- Email: `demo@adulting.local`
- Password: `adulting-demo-password`

Each run deletes the demo user and everything it owns, then recreates it; other users are left alone. Seeded dates are worked out from the day the seed runs. The demo user is created through Better Auth with its email already verified, so no email is sent.

The seed refuses to run unless `DATABASE_URL` points at localhost (or `postgres`, the CI database service). To seed another dev database by hand (e.g. the Preview Neon branch), set `DATABASE_URL` and `BETTER_AUTH_SECRET` for it and pass `pnpm db:seed --allow-remote`. Never seed production. Deploys never run the seed: `vercel-build` only migrates.

The seed lives in `packages/api/src/seed/`, one file per module. A module adds a `SeedPart` to the list in `index.ts`, creating its data through the module's own create functions (the ones `/api/v1` uses). Every user-owned table's user foreign key is `ON DELETE CASCADE`, which is how a run clears the previous demo data.

## Deploying

Vercel runs `vercel-build` in `apps/web`, which applies pending migrations before `next build`. A failed migration fails the build, so the deployment never goes live against a schema it doesn't match. Every Preview deployment migrates its own database too, so Preview must point at a separate Neon branch, never production's.

## Theming

All colours, radii and fonts are semantic CSS-variable tokens in `apps/web/src/app/globals.css`, with light and dark token sets. Components use semantic utilities (`bg-primary`, `text-muted-foreground`, `rounded-md`); ESLint rejects raw palette classes, hex codes and colour functions in `apps/web/src`. UI components follow shadcn/ui (`apps/web/components.json`).
