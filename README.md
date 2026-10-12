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

One `.env` at the repo root is read by both the web app and Drizzle Kit.

| Variable       | Required | Description                                                                                                                                  |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | Yes      | Postgres connection string (`postgres://` or `postgresql://`). Locally, the Docker database in `.env.example`; in production, the Neon URL. |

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
