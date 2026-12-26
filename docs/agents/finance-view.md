# Adding a finance view

A finance view (Net worth, Investments, Monthly Summary, Year Totals) runs through every package. Copy Net worth: read its files below, in this order, rather than surveying the other views.

| Layer             | Net worth's file                                                     | Wire it up in                                                       |
| ----------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Calculation, pure | `packages/shared/src/net-worth.ts` (+ `.test.ts`)                    | `packages/shared/src/index.ts`                                      |
| Query contract    | `netWorthViewSchema` in `packages/validation/src/finance.ts`         | `packages/validation/src/index.ts`                                  |
| Loader            | `packages/api/src/net-worth.ts` (+ `.test.ts`, through the Hono app) | `packages/api/src/index.ts`                                         |
| Route             | `packages/api/src/routes/net-worth.ts`                               | `.route(...)` in `packages/api/src/app.ts`                          |
| Page, server      | `apps/web/src/app/(app)/finance/net-worth/page.tsx`                  | an item in `financeNav`, `apps/web/src/components/app-shell/nav.ts` |
| View, server      | `apps/web/src/components/finance/net-worth-view.tsx`                 |                                                                     |
| Flow              | a `test(...)` in `apps/web/e2e/finance.spec.ts`                      |                                                                     |

The page calls the loader directly (`getNetWorth(getDb(), household.id, view)`); only client components go through `getApiClient()`.

## Gotchas

- **A new page goes at the top level of the Finance nav.** Add its `financeNav` item among the everyday pages, before the ones marked `group: "setup"`. Mark it `group: "setup"` only if it's set-once configuration (as Accounts, Categories, Due Dates and Baseline are); the sidebar groups those under Setup.

- **Pages don't set their own outer layout.** The `(app)` route group's layout renders the AppShell (sidebar and `main`); a page returns `<PageContent>` (`width="wide"` for tables and side-by-side figures, narrow otherwise) with a `<PageHeader title actions? />` first. Both are in `apps/web/src/components/app-shell/`.

- **Server components can't call helpers exported from a `"use client"` module.** Typecheck and lint pass; the page fails at render. Shared formatting helpers live in plain modules such as `apps/web/src/components/finance/category-figures.ts`.
- **Tests pin exact shapes with `toEqual`.** A field added to a result type (a view's line, a snapshot, preferences) fails every `toEqual` on that type by design, in shared and API tests alike: run them and add the field to their expectations.
- **A preference** is a key in `preferenceSchemas` (`packages/validation/src/profile.ts`) plus a nullable column on `user_preferences` and a migration (`pnpm db:generate`); plus a key on `EffectivePreferences` with its default in `withDefaults` (`packages/shared/src/preferences.ts`); `getPreferences` reads every key, and typecheck fails until the column exists and until the key has its default.
- **e2e clicks on client controls can land before hydration.** Wrap the click and its first assertion in `expect(async () => { ... }).toPass()`, as the existing flows do. The global setup reseeds the demo user each run, so state a flow saves (a dismissed prompt) starts fresh.
- **The seed is relative to today**, so flows assert patterns (`/\d{4}/`), not year-specific figures.
