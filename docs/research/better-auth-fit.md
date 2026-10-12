# Does Better Auth fit Adulting's stack?

Research for [#3](https://github.com/ozbo1973-dev/adulting/issues/3) (parent map [#2](https://github.com/ozbo1973-dev/adulting/issues/2)). Researched 2026-10-12 against Better Auth **v1.7.7** (latest stable, released 2026-09-30).

## Verdict

**It fits, with caveats.** Every requirement has a first-party, documented path: Hono mounting, a Drizzle/Postgres adapter, an Expo client with SecureStore, email/password plus magic link plus Google/Microsoft OAuth, and email sending through a callback you implement (so Resend works). It is MIT-licensed and free, with no hosted service. None of the caveats below is a blocker. They are wiring decisions to record in the spec.

## Sources

Primary sources only:

- [S1] Better Auth: Hono integration: https://www.better-auth.com/docs/integrations/hono
- [S2] Better Auth: Next.js integration: https://www.better-auth.com/docs/integrations/next
- [S3] Better Auth: Drizzle adapter: https://www.better-auth.com/docs/adapters/drizzle
- [S4] Better Auth: Database concepts (CLI): https://www.better-auth.com/docs/concepts/database
- [S5] Better Auth: Expo integration: https://www.better-auth.com/docs/integrations/expo
- [S6] Better Auth: Bearer plugin: https://www.better-auth.com/docs/plugins/bearer
- [S7] Better Auth: Email & password: https://www.better-auth.com/docs/authentication/email-password
- [S8] Better Auth: Email concepts: https://www.better-auth.com/docs/concepts/email
- [S9] Better Auth: Magic link plugin: https://www.better-auth.com/docs/plugins/magic-link
- [S10] Better Auth: OAuth concepts: https://www.better-auth.com/docs/concepts/oauth
- [S11] Better Auth: Google provider: https://www.better-auth.com/docs/authentication/google
- [S12] Better Auth: Microsoft provider: https://www.better-auth.com/docs/authentication/microsoft
- [S13] Better Auth: Options reference: https://www.better-auth.com/docs/reference/options
- [S14] Better Auth: Rate limit: https://www.better-auth.com/docs/concepts/rate-limit
- [S15] Better Auth GitHub repo and releases: https://github.com/better-auth/better-auth (`gh api` / `gh release list`, 2026-10-12)
- [S16] Better Auth Drizzle adapter source: https://github.com/better-auth/better-auth/blob/main/packages/drizzle-adapter/src/drizzle-adapter.ts
- [S17] Hono: Next.js getting started: https://hono.dev/docs/getting-started/nextjs
- [S18] Hono: RPC guide: https://hono.dev/docs/guides/rpc
- [S19] Hono client types source: https://github.com/honojs/hono/blob/main/src/client/types.ts

## 1. Hono inside Next.js (Node runtime) on Vercel

**Facts**

- Hono runs in Next.js App Router through a catch-all `app/api/[[...route]]/route.ts`, `new Hono().basePath('/api')`, and `handle(app)` exported per HTTP method. Hono states this works "when using the Node.js runtime". [S17]
- Better Auth and Hono both use Web-standard `Request`/`Response`, so no adapter is needed. Forward all methods on the auth path: `app.all("/api/auth/*", (c) => auth.handler(c.req.raw))`. The route must match Better Auth's `basePath` (default `/api/auth`). If the Hono app already has `basePath("/api")`, mount at `/auth/*`. Register it before any catch-all. [S1]
- Session check in Hono middleware: call `auth.api.getSession({ headers: c.req.raw.headers })`, `c.set("session", ...)`, and return 401 (`HTTPException`) when it is null. [S1]
- CORS (only needed cross-origin): put Hono `cors` on the auth path with an explicit origin and `credentials: true` (not `*`), and add the same origin to `trustedOrigins`. [S1] Better Auth trusts its own `baseURL` by default. [S13]
- Set `baseURL` explicitly and do not rely on request inference. `BETTER_AUTH_SECRET` (or `AUTH_SECRET`) is required in production: "if it's not set, it will throw an error". [S13]
- Next.js side: `auth.api.getSession({ headers: await headers() })` works in Server Components and Actions. The `nextCookies()` plugin (last in the plugin list) is needed for cookies set from Server Actions. [S2]
- Next.js 16 renamed middleware to `proxy.ts`. Full session validation there needs the Node runtime. `getSessionCookie()` is only an optimistic, insecure existence check, so the docs recommend also checking the session per page or route. Better Auth is "fully compatible with Next.js 16". [S2]
- Web-side Hono RPC: same-origin calls send cookies automatically. For cross-origin calls, use `hc<AppType>(url, { init: { credentials: "include" } })`. [S1][S18]

**Wiring sketch (inference from the facts above)**

```ts
// packages/api/src/auth.ts  (shared server-side auth instance)
export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, requireEmailVerification: true, sendResetPassword },
  emailVerification: { sendOnSignUp: true, sendVerificationEmail },
  socialProviders: { google: {...}, microsoft: {...} },          // optional for sign-in
  plugins: [magicLink({ sendMagicLink }), expo(), nextCookies()], // nextCookies last
  trustedOrigins: ["adulting://"],
  rateLimit: { storage: "database" },
  advanced: { backgroundTasks: { handler: waitUntil } },          // @vercel/functions
});

// packages/api/src/app.ts
const app = new Hono().basePath("/api");
app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw)); // Better Auth at /api/auth/*
const v1 = new Hono<{ Variables: { user: User; session: Session } }>()
  .use("*", requireSession)   // auth.api.getSession({ headers: c.req.raw.headers }) -> 401
  .route("/finance", finance) // ...
app.route("/v1", v1);         // /api/v1/*
export type AppType = typeof app;

// apps/web/app/api/[[...route]]/route.ts
export const runtime = "nodejs";
export const { GET, POST, PUT, PATCH, DELETE } = { GET: handle(app), ... };
```

Keep Better Auth's routes outside `/api/v1` at `/api/auth/*`. Its routes have their own versioning. Only Adulting's resource API is versioned.

## 2. Drizzle + Neon Postgres

**Facts**

- Official adapter: `@better-auth/drizzle-adapter`, `drizzleAdapter(db, { provider: "pg" })`. Drizzle must already be set up. [S3]
- Schema and migration flow: `npx auth@latest generate` writes the Better Auth tables (user, session, account, verification, plus whatever the enabled plugins add) as a Drizzle schema. Then `drizzle-kit generate` and `drizzle-kit migrate` create and apply the migrations. [S3] The Better Auth CLI `migrate` command and `getMigrations` only work with the built-in Kysely adapter. With Drizzle you must use `generate` and let your ORM migrate. [S4]
- Options: `usePlural`, `camelCase`, `schemaName` (Postgres `pgSchema`, e.g. an `auth` namespace), field and model remapping, relations-v2 support, and joins via `advanced.database.joins: true` (since 1.4.0, documented as a 2-3x speedup on `/get-session`). [S3][S16]
- The adapter needs the Drizzle relations defined and passed in through the `schema` option. [S3]
- The adapter's `transaction` option defaults to `false`. Its own source comment says to leave it off "if the database doesn't support transactions". The only unconditional `db.transaction` call is in the MySQL insert-fallback path. [S16]

**Inference:** this fits the planned `packages/database` well. The generated auth schema is just another Drizzle schema file managed by Drizzle Kit. Neon's HTTP driver (`drizzle-orm/neon-http`) does not support interactive transactions, so either keep `transaction: false` (the default) or use the Neon WebSocket/`pg` driver if transactional auth writes are wanted. Re-run `auth generate` whenever a plugin is added (for example the `rateLimit` table when `storage: "database"`).

## 3. Future Expo client (no browser-only sessions)

**Facts**

- First-party `@better-auth/expo`: add the `expo()` server plugin, and on the client `createAuthClient({ plugins: [expoClient({ scheme, storagePrefix, storage: SecureStore })] })`. [S5]
- The client keeps the session cookie in `expo-secure-store` and adds it to auth requests. It also caches the session in SecureStore so the app loads without a spinner. [S5]
- **Calling your own API:** cookies are not attached automatically. Get them with `authClient.getCookie()`, send them as a `Cookie` header, and use `credentials: "omit"`. [S5]
- Add the app scheme to `trustedOrigins` (`"adulting://"`). `exp://` wildcards are for development only. [S5]
- Social sign-in uses deep-link callbacks. Native ID-token sign-in (`idToken: { token, nonce }`) is supported for Google, Apple, and Facebook. [S5][S11]
- The current guide targets Expo SDK 55 / New Architecture and needs Metro package exports, which have been on by default since SDK 53. [S5]
- Alternative: the `bearer()` plugin returns the session token in a `set-auth-token` header and accepts `Authorization: Bearer`, but the docs say to "use this cautiously" and reserve it for clients that cannot use cookies. [S6]
- The Hono RPC client accepts `headers` as an object or a sync/async function: `headers?: Record<string,string> | (() => Record<string,string> | Promise<...>)`. [S19][S18]

**Inference:** the Hono RPC client authenticates from Expo with no extra server work:

```ts
const api = hc<AppType>(API_URL, {
  headers: async () => ({ Cookie: authClient.getCookie() }),
  init: { credentials: "omit" },
});
```

The Hono session middleware already reads the `Cookie` header via `getSession({ headers })`, so web and mobile share one middleware. Use the Expo plugin, not bearer. This satisfies the spec's "without relying on browser-only sessions" requirement: the session token lives in SecureStore and travels as an explicit header.

## 4. Sign-in methods and Resend

**Facts**

- **Email/password:** `emailAndPassword.enabled`, optional `requireEmailVerification`, scrypt hashing by default (swappable, e.g. argon2), 8-128 characters by default. Reset uses `sendResetPassword({ user, url, token }, request)`. [S7]
- **Email verification:** `sendVerificationEmail({ user, url, token }, request)`, `sendOnSignUp`, `autoSignInAfterVerification`. [S7][S8]
- **Magic link:** a plugin with `sendMagicLink({ email, token, url, metadata }, ctx)`. Links expire after 300 seconds by default. It signs up unknown emails unless `disableSignUp: true`. [S9]
- **OAuth:** built-in Google and Microsoft (Entra, `tenantId: "common"` for personal and work accounts) providers, among many others. [S11][S12]
- **Email delivery:** every email hook is a callback you implement, so call Resend's SDK inside it. Better Auth has no built-in mailer. [S7][S9] The docs say: "Avoid awaiting the email sending to prevent timing attacks" and "On serverless platforms, use `waitUntil` or similar". [S7][S8] `advanced.backgroundTasks.handler` accepts `waitUntil` from `@vercel/functions`. [S13]

## 5. Calendar OAuth overlap (relevant to the calendar ticket)

**Facts**

- The `account` table stores linked provider accounts. `linkSocial({ provider, scopes })` runs an additional OAuth flow for more scopes on an existing link (needs v1.2.7 or later). [S10][S11]
- `getAccessToken({ accountId })` returns a valid token and refreshes it first if expired. [S10]
- For Google refresh tokens, set `accessType: "offline"` and `prompt: "select_account consent"`. [S11]
- `account.encryptOAuthTokens` encrypts stored tokens at rest and defaults to **false**. [S13]
- The Microsoft provider docs don't cover extra scopes, `offline_access`, or refresh tokens. [S12]

**Inference:** Better Auth can hold the Google/Outlook calendar connections, either as sign-in providers or as accounts linked later with calendar scopes requested incrementally through `linkSocial`, and it handles token refresh. That removes a hand-rolled OAuth/token store from the calendar work. Turn on `encryptOAuthTokens`. The Microsoft calendar scopes (`Calendars.ReadWrite`, `offline_access`) need a spike to confirm they pass through `linkSocial` `scopes`. Google's sensitive-scope app verification is a Google policy question that Better Auth does not change.

## 6. Maturity, licensing, cost

**Facts** [S15]

- MIT license. Self-hosted library with no per-user cost.
- Very active: about 30k GitHub stars, pushed to on the day of research, 1.7.x patch releases every few days, and minors roughly every 1-4 months (1.4.0 Nov 2025, 1.5.0 Mar 2026, 1.6.0 Apr 2026, 1.7.0 Aug 2026). The 1.6.x line still receives backported patches.
- About 870 open issues.

## Caveats to record

1. **Rate limiting:** it is on in production by default, but stored **in memory**, which the docs call unsuitable for serverless. Use `rateLimit.storage: "database"` (adds a table) or secondary storage. [S14]
2. **Email sends on Vercel:** don't await sends in the hooks. Route them through `waitUntil` (`advanced.backgroundTasks`) or the email may be lost when the function freezes. [S7][S13]
3. **Migrations:** use `auth generate` and then Drizzle Kit, never `auth migrate`. Re-generate after adding or removing plugins. [S4]
4. **Neon HTTP driver + transactions:** keep the adapter's `transaction: false` (the default), or use a driver that supports transactions. [S16]
5. **Route protection:** `proxy.ts` cookie checks are only optimistic. Hono middleware on `/api/v1` and per-page `getSession` checks are the real gate. [S2]
6. **Expo specifics:** the API client must send `Cookie` manually with `credentials: "omit"`. Production `trustedOrigins` holds only the app scheme. The guide targets Expo SDK 55 / New Architecture. [S5]
7. **Fast release cadence:** pin minor versions and read release notes when upgrading. One upgrade note already required restarting pending redirect-based social sign-ins. [S5][S15]
8. **OAuth tokens at rest:** `encryptOAuthTokens` is off by default and should be on for calendar tokens. [S13]

## Open questions (not answered by primary sources here)

- Whether Microsoft `Calendars.ReadWrite` + `offline_access` work through `linkSocial` scopes with refresh as expected (the provider docs are silent). Worth a short spike under the calendar ticket.
- Which sign-in methods to launch with (password only, magic link, social) is a product decision, not a fit question.
