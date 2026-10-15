# Adulting

A personal-management application that helps a user stay organized across areas of adult life, starting with Finances and Vehicles. See the [MVP specification](docs/Adulting_MVP_Specification_v0.5.md) and the [glossary](GLOSSARY.md).

## Layout

```text
apps/
  web/            Next.js (App Router) web app; mounts the API at /api/v1
packages/
  api/            Hono API (createApp) and its typed RPC client (@adulting/api/client)
  database/       Drizzle schema, client and migrations
  validation/     Shared Zod schemas
  shared/         Shared types, rules and utilities
```

The API is not a separate service: Hono runs inside Next.js on the Node.js runtime (`apps/web/src/app/api/v1/[[...route]]/route.ts`). The web app calls it through the Hono RPC client, so request and response types come from the route definitions.

## Local setup

Requirements: Node.js 24+, pnpm 11 (`corepack enable`), and Docker for the local database.

```sh
pnpm install
cp .env.example .env
pnpm db:setup        # start local Postgres in Docker and apply migrations
pnpm dev             # http://localhost:3000
```

The home page shows whether the API can reach the database (`GET /api/v1/health`).

## Environment variables

One `.env` at the repo root is read by both the web app and Drizzle Kit. In production the values live in the Vercel project's environment variables; Neon and QStash are connected through the Vercel Marketplace, which sets their variables.

| Variable                     | Required | Description                                                                                                                                                                                       |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | Yes      | Postgres connection string (`postgres://` or `postgresql://`). Locally, the Docker database in `.env.example`; in production, the Neon pooled URL. Run migrations against Neon's unpooled URL. |
| `RESEND_API_KEY`             | Later    | Resend API key for sending email (auth emails, reminders).                                                                                                                                        |
| `QSTASH_URL`                 | Later    | QStash regional API endpoint. Locally, use the values printed by the QStash dev server (`npx @upstash/qstash-cli dev`), not production's.                                                      |
| `QSTASH_TOKEN`               | Later    | QStash token for publishing messages and creating schedules.                                                                                                                                      |
| `QSTASH_CURRENT_SIGNING_KEY` | Later    | Verifies that incoming requests came from QStash.                                                                                                                                                 |
| `QSTASH_NEXT_SIGNING_KEY`    | Later    | Next QStash signing key, used during key rotation.                                                                                                                                                |
| `GOOGLE_CLIENT_ID`           | Later    | Google OAuth client ID (sign-in). Redirect URI: `<origin>/api/auth/callback/google`.                                                                                                             |
| `GOOGLE_CLIENT_SECRET`       | Later    | Google OAuth client secret.                                                                                                                                                                       |
| `MICROSOFT_CLIENT_ID`        | Later    | Microsoft Entra Application (client) ID (sign-in; multitenant + personal accounts). Redirect URI: `<origin>/api/auth/callback/microsoft`.                                                       |
| `MICROSOFT_CLIENT_SECRET`    | Later    | Microsoft Entra client secret **Value** (not the Secret ID). Expires; renew before the expiry date.                                                                                              |

"Later" variables are provisioned but not yet read by the app; they become required when the feature that uses them ships.

## Scripts

| Command            | What it does                                              |
| ------------------ | --------------------------------------------------------- |
| `pnpm dev`         | Run the web app and API locally                           |
| `pnpm build`       | Production build of the web app                           |
| `pnpm typecheck`   | Type-check every package                                  |
| `pnpm lint`        | ESLint across the repo                                    |
| `pnpm test`        | Vitest across the repo (database tests use in-memory PGlite) |
| `pnpm db:setup`    | `db:up` then `db:migrate`                                 |
| `pnpm db:up` / `db:down` | Start / stop the local Postgres container           |
| `pnpm db:generate` | Generate a migration from schema changes                  |
| `pnpm db:migrate`  | Apply migrations to `DATABASE_URL`                        |

## Theming

All colours, radii and fonts are semantic CSS-variable tokens in `apps/web/src/app/globals.css`, with light and dark token sets. Components use semantic utilities (`bg-primary`, `text-muted-foreground`, `rounded-md`); ESLint rejects raw palette classes, hex codes and colour functions in `apps/web/src`. UI components follow shadcn/ui (`apps/web/components.json`).
