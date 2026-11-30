# Which screens read the Baseline, and what each assumes

Research for [#257](https://github.com/ozbo1973-dev/adulting/issues/257), part of map
[#256](https://github.com/ozbo1973-dev/adulting/issues/256) (up to 3 past years of Baseline). Read from `main` at
`108a3e9`. Every claim cites the file it comes from.

The proposed model: up to 3 Baselines, one per consecutive calendar year, ending the year before the first Budget
Month; only the oldest may be partial; each has the same figures as today's (a Dec 31 Balance Snapshot per Account,
one income total, one expense total).

## Summary

There are two kinds of reader:

- **Readers of the Baseline row** (its start month and totals) assume there is one. They are `getBaseline`,
  `saveBaseline`, `deleteBaseline`, the `/api/v1/baseline` routes, `createBudgetMonth`'s overlap check, Year Totals'
  comparison, the Baseline page and form, the Budget page's Baseline step, and Year Totals' header link and prompt.
  All of these need to change.
- **Readers of Baseline balances** only see Balance Snapshots that carry a `baseline: boolean` flag. These are Net
  Worth, Investments, Monthly Summary, the month-end series on the Dashboard, Year Totals' per-Account change, and
  the Account page. They work the same with more Dec 31 snapshots and mostly need no change. The exceptions are the
  "Edit Baseline" link, which doesn't say which year, and a question about what a blank balance means once there
  are several years (see "Things that could change the design").

## Inventory

### Database

| What | File | Single-Baseline assumption | Change? |
|---|---|---|---|
| `baseline` table | `packages/database/src/schema/finance.ts` (l. 93-126) | `householdId` is `.unique()`, and the doc comment says "at most one". `startMonth` holds both the year and the partial start. | **Yes.** Drop the unique on `household_id`. Add a unique on (household, year), which needs a year column or an expression index on `left(start_month, 4)`. Keep `baseline_id_household_id_unique` (the FK target). Write a migration. |
| `balance_snapshot.baseline_id` + `balance_snapshot_baseline_fk` | same file (l. 139-154) | None. Each snapshot points to its own Baseline by id, and deletes cascade. | No. This already supports several Baselines. |
| `balance_snapshot_account_id_date_unique` | same file (l. 156) | One balance per Account per date. Different Baselines close on different Dec 31s, so they never collide with each other. | No. |
| Migration history | `packages/database/migrations/0010_baseline.sql`, `0028_households.sql`, `0029_budget_household.sql`, `0009_baseline_prompt_dismissed.sql` | 0010 created `baseline_user_id_unique`, which later became the household unique. | A new migration drops `baseline_household_id_unique`. |
| `household.baseline_prompt_dismissed` | `packages/database/src/schema/households.ts` (l. 15-16) | A single "add a Baseline" prompt. | Probably no. The prompt can stay "you have none". |

### Shared helpers (`@adulting/shared`)

| What | File | Assumption | Change? |
|---|---|---|---|
| `baselineYear`, `baselineLabel`, `baselineDate` | `packages/shared/src/baseline.ts` | Each takes one start month and works on one Baseline. | No. They are per-Baseline and reusable as they are. |
| `baselineBlocksMonth(startMonth, month)` | same | Blocks months in or before that Baseline's year. | Signature is fine if the caller passes the **latest** Baseline's start month. Callers must change (see `createBudgetMonth`). |
| Module comment ("The Baseline: figures ... for the calendar year before their first Budget Month") | same (l. 1-2) | Singular. | Wording only. |
| `BASELINE_LABEL` / `BASELINE_NOTE` | same | Neither names a year. | No. Consider showing the year next to the mark where several Baselines could appear together. |
| `DatedBalance.baseline?: boolean` | `packages/shared/src/balance-as-of.ts` (l. 5-8) | A flag, with no Baseline id or year. | No. The year can be derived from the date (always `YYYY-12-31`). |
| `yearTotals({ baseline?: BaselineCashFlow })`, `YearTotals.comparison` | `packages/shared/src/year-totals.ts` (l. 33-46, 63-91, 132-140) | One optional comparison column. The per-Account change already uses the "prior year's last snapshot, which may be its Baseline balance" rule. | The function needs no change if the comparison stays "first Budget year vs the Baseline just before it". If Baseline years get their own year-over-year view (Baseline Y-1 against Baseline Y-2), that is a new shape. |
| `netWorth` (`baseline`, `sinceBaseline`) | `packages/shared/src/net-worth.ts` (l. 17-27, 79-92) | Flags only. | No. |
| `investments` (`baseline`, `previousBaseline`) | `packages/shared/src/investments.ts` (l. 25-30, 73-88) | Flags only. | No. |
| `monthlySummary` (`startingBaseline`) | `packages/shared/src/monthly-summary.ts` (l. 22-24, 89-92) | Flag only. The starting balance carries forward from the latest snapshot (ADR 0003). | No. |
| `effectivePreferences.baselinePromptDismissed` | `packages/shared/src/preferences.ts` (l. 14, 34) | One prompt. | No. |

### Validation (`@adulting/validation`)

| What | File | Assumption | Change? |
|---|---|---|---|
| `baselineInputSchema` / `BaselineInput` | `packages/validation/src/finance.ts` (l. 167-198) | "The whole Baseline, saved in one go". The doc says its year is "the calendar year before the first Budget Month, **or earlier**". | **Yes.** Either it becomes one year's Baseline sent to a year-keyed route, or a set of 1-3 that is checked for consecutive years with only the oldest partial. Only the oldest may start after January, so a later Baseline's `startMonth` must be `YYYY-01`. |
| `baselinePromptDismissed` in the profile/preferences contract | `packages/validation/src/profile.ts` (l. 45-46) | One prompt. | No. |

### API (`@adulting/api`)

| What | File | Assumption | Change? |
|---|---|---|---|
| `getBaseline(db, householdId)` / `Baseline` type | `packages/api/src/baseline.ts` (l. 14-41), exported in `packages/api/src/index.ts` (l. 28) | `const [row] = ... where householdId`, so it returns one or `undefined`. With several rows it would **silently pick an arbitrary one**. | **Yes.** Add `listBaselines` (oldest or newest first) or `getBaseline(year)`. Every caller below must choose which one it wants. |
| `saveBaseline` | same (l. 43-83) | Upserts with `onConflictDoUpdate({ target: baseline.householdId })`, so it creates or replaces the one Baseline. "Moving" means changing its `startMonth`. Checks `baselineBlocksMonth` against the first Budget Month only. | **Yes.** The conflict target becomes (household, year), or the whole set is saved at once. It needs the new rules: at most 3, consecutive years, latest year = year before the first Budget Month, only the oldest partial. Today's "move" (change the year) has to be redefined. |
| `deleteBaseline` | same (l. 85-92) | Deletes every Baseline row for the Household, which is the one. | **Yes.** Delete one year. To keep the years consecutive, only the oldest or the newest can be removed without leaving a gap (needs a decision). |
| `/api/v1/baseline` GET / PUT / DELETE | `packages/api/src/routes/baseline.ts`, mounted in `packages/api/src/app.ts` (l. 79) | The route is a singleton with no id or year. GET returns 404 `not_found` with none. | **Yes.** List plus per-year routes (e.g. `/baseline/:year`), or a whole-set PUT. The web client (`api.v1.baseline.$put/$delete`) changes with it. |
| `createBudgetMonth` overlap check | `packages/api/src/budget-months.ts` (l. 94-109) | Reads **its own** `[baseline]` row straight from `schema.baseline` (not through `getBaseline`), then `baselineBlocksMonth`, returning `month_in_baseline` with `baselineYear`. With several rows it would also pick an arbitrary one. | **Yes.** Check against the latest Baseline's year (or `max(start_month)`). |
| `getYearTotals` | `packages/api/src/year-totals.ts` (l. 13-46) | Compares only when `year` is the first Budget year, using `getBaseline()`, whatever that Baseline's year is. | **Yes.** It should pick the Baseline for `year - 1` (the latest). |
| `BudgetFailure` codes `baseline_overlaps_budget`, `baseline_date_taken`, `baseline_balance`, `month_in_baseline` | `packages/api/src/budget.ts` (l. 42-45) | None structurally. | Probably add codes for the new rules (e.g. not consecutive, too many, only the oldest may be partial). |
| Messages for those codes | `packages/api/src/routes/budget-failure.ts` (l. 48-60) | `baseline_overlaps_budget`: "Your Baseline's year must end before your first budget month." `baseline_date_taken`: "on Dec 31 of that year". `month_in_baseline`: "Your Baseline covers {year} ... first remove your Baseline or move it to an earlier year." | **Yes, the wording.** "Your Baseline" becomes "your Baselines" or "your {year} Baseline". `baseline_date_taken` should name the year, because a set save could hit any of 3 Dec 31s. `month_in_baseline`'s advice to "move it to an earlier year" no longer works with a consecutive chain (see below). |
| Balance Snapshot `baseline` flag; update/delete refuse `baseline_balance` | `packages/api/src/balance-snapshots.ts` (l. 10-24, 103, 127-132) | `baseline: baselineId is not null`, a flag with no year. | No. If the "Edit Baseline" link should go to a year, the year comes from `date`. |
| `withSnapshotsUpTo` | same (l. 27-39) | Returns every snapshot up to a date, Baseline ones included. | No. |
| `getNetWorth` / `monthNetWorth` | `packages/api/src/net-worth.ts` | Snapshot-based. A Baseline balance shows when it is the latest by month-end or the one "since". | No. |
| `getInvestments` | `packages/api/src/investments.ts` | Snapshot-based. | No. |
| `getMonthlySummary` | `packages/api/src/monthly-summary.ts` (l. 15-45) | The starting balance carries forward from the latest snapshot, which may be a Baseline balance. | No. |
| `monthEndSeries` (Net Worth / Investments series) | `packages/api/src/month-end-series.ts` | "Baselines included" (already plural in the comment). It starts from the first month with any balance, capped at `SERIES_MONTHS` = 12. | No. Older Baselines move `firstWithBalance` earlier, but the 12-month cap means a 2-3-year-old Dec 31 only appears when browsing back. |
| Dashboard finance | `packages/api/src/dashboard.ts` (l. 121-167) | It uses only `monthNetWorth`, `investmentsMonthEnd` and `monthEndSeries` on snapshots. It never reads the Baseline row. The UI file `dashboard-view.tsx` only matches "baseline" through the CSS class `items-baseline`. | No. |
| `baselinePromptDismissed` as an "anyone changes" Household setting | `packages/api/src/household-settings.ts` (l. 19) | One prompt. | No. |
| Household copy on leave/move | `packages/api/src/household-move.ts`, `household-tables.ts` | Copies record tables generically (the `baseline` table is listed in `household-tables.test.ts`) and remaps ids. | No code change expected. It copies every row it finds. |
| Seed | `packages/api/src/seed/baseline.ts`, `seed/index.ts` | Seeds one Baseline for `first year - 1` starting in January, with one Account left out and one at 0. | Optional. Seeding 2-3 years (oldest partial) would exercise the new rules in dev and e2e. |

### Web (`apps/web`)

| What | File | What it shows / does | Assumption | Change? |
|---|---|---|---|---|
| Baseline page `/finance/baseline` | `apps/web/src/app/(app)/finance/baseline/page.tsx` | Intro text, "Your Baseline covers {label}" + mark, or "Skip for now"; one `BaselineForm`, defaulting a new one to `${firstYear-1}-01`. | "Adds, edits, moves or removes the user's one Baseline." The copy describes one year. | **Yes.** List the years, add an earlier year (only the next-older one), and edit or remove each. The default start for the next one is the oldest year minus 1. |
| `BaselineForm` | `apps/web/src/components/finance/baseline-form.tsx` | Start month (`type="month"`), income and expenses, one balance per Account (blank = none, 0 = zero), Save, and Remove ("Remove your Baseline and its Dec 31 balances?"). | One form for the one Baseline. Any start month is allowed, so the year can be moved. PUT and DELETE go to the singleton route. | **Yes.** One per year. The start-month field should probably become a "starts in" month picker only for the oldest year (later ones are full years). The delete confirmation should name the year. |
| Budget page Baseline step | `apps/web/src/app/(app)/finance/budget/page.tsx` (l. 14-82) | Shown only with no Budget Months: "Your Baseline covers {label}" + "Edit your Baseline", or "Add a Baseline". Copy: "the year before you start". | One label. | **Small.** Show the years covered (e.g. "2023 (Aug–Dec)–2025") or the newest one. Copy could mention "up to 3 years". |
| Year Totals page | `apps/web/src/app/(app)/finance/year-totals/page.tsx` | Header link "Edit your Baseline" / "Baseline". Shows `BaselinePrompt` when it has years, no Baseline, and the prompt isn't dismissed. The year selector lists **only Budget years**. | `getBaseline` is truthy or not. | **Small.** The link text maybe becomes "Your Baselines". Deciding whether Baseline years appear in the year selector is a design question. |
| `YearTotalsView` / `ComparedCashFlow` | `apps/web/src/components/finance/year-totals-view.tsx` (l. 60-95, 128-147, 164, 244-246, 337) | A comparison column headed by `comparison.label` + mark, plus marks on per-Account balance and "since" lines. | One comparison. | No, if the comparison stays "first year vs latest Baseline". |
| `BaselinePrompt` | `apps/web/src/components/finance/baseline-prompt.tsx` | A card: "A Baseline is your figures for the year before you started ...", "Add a Baseline", "Dismiss" (PATCH preference). | Describes one year. | Copy only, optional. |
| `BaselineMark` / `BaselineNote` | `apps/web/src/components/finance/baseline-mark.tsx` | A badge "Baseline (entered by you)" and a note. | Doesn't show a year. | No. Optionally take a year where several Baseline balances appear in one list. |
| Account balances (Account page) | `apps/web/src/components/finance/account-balances.tsx` (l. 80, 124-126, 171-183), used by `app/(app)/finance/accounts/[id]/page.tsx` | Marks Baseline snapshots. A Baseline row's action is the link "Edit Baseline" to `/finance/baseline` instead of edit/delete. | The link has no year. | **Small.** Link to the right year (`/finance/baseline?year=` or `#year`) from `snapshot.date`. An Account can now list up to 3 marked rows. |
| Net Worth view | `apps/web/src/components/finance/net-worth-view.tsx` (l. 70, 85, 195) | Marks `baseline` / `sinceBaseline` lines. | Flags. | No. |
| Investments view | `apps/web/src/components/finance/investments-view.tsx` (l. 48, 70, 109-110) | Marks `baseline` / `previousBaseline`. | Flags. | No. |
| Month summary | `apps/web/src/components/finance/month-summary.tsx` (l. 36, 66-73) | "The starting balance carries forward the Dec 31 Baseline balance of {accounts}." | Flags. The copy doesn't name a year. | No. |
| Dashboard view | `apps/web/src/components/dashboard/dashboard-view.tsx` | Only the CSS `items-baseline`. Its series come from the API. | n/a | No. |
| Finance nav | `apps/web/src/components/app-shell/nav.ts` (l. 36), `nav.test.ts` | One "Baseline" Setup item. | Singular label. | Probably no (or "Baselines"). |
| Privacy page | `apps/web/src/app/privacy/page.tsx` (l. 52) | "... balance snapshots, due dates and your Baseline." | Singular. | Wording only ("your Baselines"). |

### Tests and fixtures

| File | What it covers | Change? |
|---|---|---|
| `packages/api/src/baseline.test.ts` | Save, overlap (`baseline_overlaps_budget`), blocking months (`month_in_baseline`) "until it is moved to an earlier year or removed", "edited and moved whole", remove, `baseline_balance`, `baseline_date_taken`, Household delete. | **Yes.** Rewritten around years. The "moved to an earlier year" and "moved whole" cases encode today's single-movable-Baseline model. |
| `packages/shared/src/baseline.test.ts` | Year, label, date, `baselineBlocksMonth`. | No. |
| `packages/shared/src/year-totals.test.ts` (26 hits), `packages/api/src/year-totals.test.ts` | The comparison, and changes from Baseline balances. | Add a case choosing the latest of several Baselines. |
| `packages/api/src/net-worth.test.ts`, `investments.test.ts`, `monthly-summary.test.ts`, `dashboard.test.ts`, `balance-snapshots.test.ts`; `packages/shared/src/net-worth.test.ts`, `investments.test.ts`, `monthly-summary.test.ts` | Baseline flags on snapshots, created via `PUT /api/v1/baseline`. | Only where the route shape changes. |
| `packages/api/src/household-leaving.test.ts`, `households.test.ts`, `household-tables.test.ts`, `profile.test.ts`, `packages/database/src/household-migration.test.ts`, `packages/shared/src/preferences.test.ts` | They insert one `baseline` row directly, or cover the prompt preference. | No (maybe add a 2-row copy case). |
| `packages/api/src/seed/seed.test.ts` | The seeded Baseline. | If the seed changes. |
| `apps/web/e2e/finance.spec.ts` (l. 25-40, 665-732, 783), `apps/web/e2e/app-shell.spec.ts` (l. 16) | "Your Baseline covers \d{4}", "Edit your Baseline", Save/Remove, prompt dismissal. | **Yes**, with the Baseline page's new UI. |

### Docs

| File | Assumption | Change? |
|---|---|---|
| `GLOSSARY.md` (l. 37-39) | "A Household has at most one Baseline" (added in #252). | **Yes.** |
| `docs/Adulting_MVP_Specification_v0.5.md` (l. 119-134, 210, 232) | "Baseline (optional, one only)". L. 210 lists **"More than one Baseline year" as explicitly out of MVP scope**. L. 232: "one optional prior calendar year". | **Yes.** Or record the change in an ADR. |
| `CODING_STANDARDS.md` (l. 19) | Uses the Baseline flag as an example. | No. |
| `docs/agents/finance-view.md`, `docs/out-of-scope/finance-totals-group.md` | Mention the Baseline as a Setup page. | No. |
| ADRs | None is about the Baseline. ADR 0003 (starting balance carries forward from the latest snapshot) governs what a blank year means. | A new ADR is a candidate. |

## Things that could change the design

1. **Today's Baseline doesn't have to be adjacent.** `saveBaseline` only checks that its year ends before the first
   Budget Month (`packages/api/src/baseline.ts` l. 56-57), and the input schema says "or earlier"
   (`packages/validation/src/finance.ts` l. 177-178). A Household starting in 2026 can have a 2023 Baseline.
   `getYearTotals` would then compare 2026 with "2023" (`year-totals.ts` l. 37). A migration to the
   consecutive-chain rule has to decide what to do with existing non-adjacent Baselines: keep them as the only
   (oldest) year, or refuse to add more until they're moved.
2. **"Move your Baseline to an earlier year" stops working.** Today the advice for adding a Budget Month inside the
   Baseline year is to move the Baseline earlier or remove it (`routes/budget-failure.ts` l. 57-60, tested in
   `baseline.test.ts` l. 107-126). With a chain whose latest year must be the year before the first Budget Month,
   adding an earlier Budget Month means removing or shifting **every** Baseline that would overlap. The chain may
   also need to "re-anchor" when the first Budget Month moves earlier. Is the "latest = year before the first
   month" rule enforced only when saving (like today's overlap check), or kept as an invariant?
3. **Two readers silently pick an arbitrary row once there are several.** `getBaseline` and `createBudgetMonth`
   both destructure `const [row]` from a query filtered by Household only, with no `orderBy`
   (`baseline.ts` l. 32, `budget-months.ts` l. 103-106). They won't fail; they'll pick whichever row Postgres
   returns. Both must change in the same PR as the schema change, not after it.
4. **A blank balance means something different with several years.** The form says "Leave an account blank if it
   didn't exist yet: its first year changes from its first snapshot" (`baseline-form.tsx`). But balances carry
   forward from the latest snapshot (ADR 0003, `balanceAsOf`). An Account with a 2023 Baseline balance that is left
   blank in 2024 and 2025 will show its 2023 balance as its Dec 31 2025 balance, and its first-year change will span
   3 years. The design needs a rule, such as "blank in a later year only if also blank in every earlier one", or
   accepting carry-forward.
5. **Only the latest Baseline has a reader for its totals.** Year Totals compares only the first Budget year, and its
   year selector lists only Budget years (`year-totals/page.tsx` l. 24-27). So the income and expense totals of the
   2nd and 3rd Baselines would appear nowhere except the Baseline page, unless Year Totals gains Baseline years (or a
   trends view). That is the main question for "why enter 3 years". The per-Account balances of older years do
   surface on Net Worth and Investments when browsing to those months, because those pages accept any month.
6. **Snapshots carry a flag, not an id or year.** `baseline: boolean` in `balance-snapshots.ts` l. 23. That is
   enough for the marks, and the year comes from the date for "Edit Baseline" deep links. No API change is needed
   there.
7. **The MVP spec rules this out.** It lists "More than one Baseline year" as out of scope
   (`docs/Adulting_MVP_Specification_v0.5.md` l. 210), and the GLOSSARY line was only just added (#252). The effort
   should update both and probably record an ADR.
