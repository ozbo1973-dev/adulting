# Scheduling server-side reminders on Vercel

Research for [#4](https://github.com/ozbo1973-dev/adulting/issues/4) (parent map: #2). Sources checked 2026-10-12.

**Question.** What should deliver Adulting's server-side reminders (maintenance, appointments, financial due dates, sent as in-app notifications and Resend email) on Vercel? Delivery must not depend on an open browser and must never send twice.

## Recommendation

**The database is the scheduler, and an external tick sweeps it.**

1. When a reminder-bearing item is created or edited, compute its delivery instants in UTC from the item's date, the user's IANA time zone, and the user's timing preference. Store one row per (source item, occurrence, channel) in a `reminder_deliveries` table with a `due_at` column.
2. One authenticated endpoint (a Hono route, Node runtime) sweeps due rows. It claims them atomically, writes the in-app notification, and sends the email through Resend.
3. Something calls that endpoint on a fixed tick, every 15 minutes by default:
   - **On Vercel Hobby (free):** an **Upstash QStash schedule**. It is free up to 10 schedules and 1,000 messages/day. A 15-minute tick is 96 messages/day.
   - **On Vercel Pro ($20/month):** a **Vercel Cron Job** (`*/15 * * * *`). This drops the extra vendor.

   The endpoint and the sweep code are identical either way. Only the trigger and the auth check change, so the choice between the two can be made, or reversed, at any time.

**Plan required:** none. This works on Vercel Hobby at $0 when QStash is the trigger. Paying for Pro is optional; it buys only "no third vendor".

Why not Vercel Cron alone on Hobby: Hobby cron runs **at most once per day** and may fire **anywhere within the hour** (±59 min). Any more frequent expression fails the deploy ([Vercel: Cron usage & pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)). That is too coarse for appointment reminders like "2 hours before".

## Facts by mechanism

### Vercel Cron Jobs

| | Hobby | Pro |
|---|---|---|
| Cron jobs per project | 100 | 100 |
| Minimum interval | once per day (more frequent fails deployment) | once per minute |
| Precision | per-hour (±59 min) | per-minute |

Source: [Vercel: Usage & Pricing for Cron Jobs](https://vercel.com/docs/cron-jobs/usage-and-pricing).

- Vercel triggers a cron with an HTTP GET to the **production** deployment URL. The user agent is `vercel-cron/1.0` and the expression is sent in an `x-vercel-cron-schedule` header. **The timezone is always UTC** ([Vercel: Cron Jobs](https://vercel.com/docs/cron-jobs)).
- Delivery guarantees, verbatim: "Cron job delivery is best effort... occasional transient network errors can prevent a request from reaching your function." Also: "Cron delivery can also occasionally invoke the same scheduled run more than once." And: "Vercel will not retry an invocation if a cron job fails." If a run outlasts the interval, a second instance can overlap it. Vercel recommends "idempotent and reconciliation-based" jobs plus a lock ([Vercel: Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs)).
- Auth: set a `CRON_SECRET` env var and Vercel sends `Authorization: Bearer <CRON_SECRET>`. Crons don't follow redirects. They don't run under `next dev`; call the route by hand instead (same page).
- Duration is the same as for Functions. With Fluid compute the default and maximum are 300 s on Hobby; Pro defaults to 300 s with a maximum of 800 s ([Vercel: Functions limits](https://vercel.com/docs/functions/limitations)). That is ample for a sweep at personal scale.
- Pricing: crons are included on all plans and billed as ordinary function usage. Pro is a $20/month platform fee that includes $20 of usage credit ([Vercel: Pro plan](https://vercel.com/docs/plans/pro-plan)). Hobby includes 1,000,000 function invocations/month and is restricted to "non-commercial, personal use only" ([Vercel: Hobby plan](https://vercel.com/docs/plans/hobby)).

### Upstash QStash (external trigger that calls the Vercel endpoint)

- Free tier: **1,000 messages/day, 10 active schedules, 7-day max delay**. Each retry counts as a message. Pay-as-you-go is $1 per 100K messages ([Upstash: QStash pricing](https://upstash.com/pricing/qstash)).
- A schedule is created by publishing with an `Upstash-Cron` header. The expression is UTC by default and accepts a `CRON_TZ=` prefix with any IANA zone. "It can take up to 60 seconds for the schedule to be loaded… and triggered for the first time" ([Upstash: Schedules](https://upstash.com/docs/qstash/features/schedules)).
- Failed deliveries (non-2xx) are retried **3 times by default** with exponential backoff, `delay = min(86400, e ** (2.5*n))` seconds ([Upstash: Retry](https://upstash.com/docs/qstash/features/retry)). Retries make duplicate calls possible, so the endpoint must be idempotent. The sweep design below already is.
- Requests carry a JWT in the `Upstash-Signature` header. Verify it with the SDK `Receiver` (current and next signing keys) against the **raw** body ([Upstash: Verify signatures](https://upstash.com/docs/qstash/howto/signature)).
- Publish-side deduplication (`Upstash-Deduplication-Id`) has a **10-minute window** ([Upstash: Deduplication](https://upstash.com/docs/qstash/features/deduplication)). It only stops double-enqueueing and is not a send guarantee.
- Budget: a 15-minute tick is 96/day and a 5-minute tick is 288/day. Both fit the free 1,000/day even if every call retries 3 times (a 15-minute tick worst case is 384/day). A **1-minute tick (1,440/day) does not fit the free tier.**

### Vercel Workflows (durable `sleep` until each reminder)

- Hobby includes **50,000 Workflow events/month** and 1 GB of data written. Beyond that, events cost $0.02 per 1K. Managed persistence is retained for **1 day after run completion on Hobby** and 7 days on Pro. **Maximum `sleep` duration: no limit**, and Schedules/cron: no limit ([Vercel: Workflow pricing & limits](https://vercel.com/docs/workflows/pricing)).
- `sleep()` accepts a duration or a future `Date` and suspends "without consuming any resources" ([Workflow SDK: sleep](https://workflow-sdk.dev/docs/api-reference/workflow/sleep)). Steps retry 3 times by default ([Workflow SDK: Workflows and steps](https://workflow-sdk.dev/docs/foundations/workflows-and-steps)). Each step has a stable `stepId` "that stays the same across retries"; the docs recommend it as the idempotency key for third-party calls ([Workflow SDK: Idempotency](https://workflow-sdk.dev/docs/foundations/idempotency)).
- Workflows are built on Vercel Queues. Hobby gets the first 1,000,000 queue operations, and a queue message's maximum delay is 7 days ([Vercel: Queues pricing](https://vercel.com/docs/queues/pricing)).

### Inngest

- The Free plan has **50k executions/month** and 5 concurrent steps. Trace history is kept for 24 hours and the maximum run length is 30 days. The next tier is Pro at **$99/month** ([Inngest: Pricing](https://www.inngest.com/pricing)).
- Cron triggers support a `TZ=` prefix (UTC by default). Inngest warns that around DST changes a cron can run "zero, one, or two times". Per-item scheduling is done with an event `ts` in the future or `step.sleepUntil()` ([Inngest: Scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)). Free-plan functions auto-pause after 20 consecutive failures (same page).

### GitHub Actions `schedule` (considered only as a fallback ticker)

- The shortest interval is 5 minutes. Scheduled runs "can be delayed during periods of high loads" and "some queued jobs may be dropped". In public repos they are disabled after 60 days without activity ([GitHub Docs: Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)). Too unreliable to be the primary trigger.

### Constraints from the rest of the stack

- **Neon Free:** 100 CU-hours/project/month, or about 400 h of a 0.25 CU compute. Scale-to-zero uses a **fixed 5-minute idle timeout on Free**. If the allowance runs out, the compute is "suspended until the next billing period" ([Neon: Plans](https://neon.com/docs/introduction/plans)). *Inference:* a tick every ≤5 minutes keeps the database awake around the clock, roughly 730 h × 0.25 CU ≈ 180 CU-h/month, and would exhaust the free allowance. A 15-minute tick keeps it awake about a third of the time, roughly 60 CU-h/month before user traffic. Hourly costs roughly 15–20 CU-h. **This, not Vercel or QStash, is the real reason to tick every 15 minutes or slower.**
- **Resend idempotency:** the `Idempotency-Key` header (1–256 chars) is remembered for **24 hours**. A retry with the same key and payload returns the original response "without actually sending the email again". The same key with a different payload returns 409 `invalid_idempotent_request`. A request still in flight returns 409 `concurrent_idempotent_requests` ([Resend: Idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)).

## Comparison

| Option | Plan / cost at MVP scale | Precision | Extra vendor | Main drawback |
|---|---|---|---|---|
| **DB sweep + QStash tick** (recommended on Hobby) | $0 (Vercel Hobby + QStash free) | tick interval (15 min) | Upstash | One more account, secret, and signature check |
| **DB sweep + Vercel Cron** (recommended if on Pro) | $20/month Pro | tick interval, per-minute precision | none | Costs $20/month. Cron is best-effort with no retries, but the sweep catches up on the next tick |
| DB sweep + Vercel Cron on Hobby | $0 | once a day, ±59 min | none | Too coarse for time-of-day appointment reminders. Only OK for a daily digest |
| Vercel Workflows, one durable `sleep` per reminder | $0 within 50k events/month | to the second | none | Schedule state lives outside Postgres. Every edit, delete, or preference change must cancel and restart runs. Hobby keeps run data only 1 day. Newer product |
| Inngest (`sleepUntil` or cron) | $0 within 50k executions; next tier $99/month | to the second | Inngest | Second source of truth for schedules, same as Workflows. Big price cliff. Overkill for a personal app |
| GitHub Actions schedule | $0 | ≥5 min, delayed or dropped under load | GitHub | Documented drops and delays |

**Why sweep instead of per-reminder timers.** Reminders here come from editable data: a due date moves, an appointment is cancelled, a user changes time zone or lead time. With a sweep, the `reminder_deliveries` rows in Postgres are the only schedule. An edit is one transactional `UPDATE`/`DELETE` next to the domain write. A missed or duplicated tick is harmless because the next tick reconciles, which is exactly the pattern Vercel's cron docs prescribe. Per-reminder timers (Workflows, Inngest, QStash delayed messages) need a cancel-and-reschedule step on every edit, and that step can drift from the database. The cost is precision: reminders go out up to one tick late. Up to 15 minutes late is acceptable for maintenance, bills, and appointment lead times measured in hours or days.

## De-duplication pattern (Neon + Drizzle + Resend)

Both triggers above are at-least-once, and Vercel also allows overlapping runs. So "never twice" has to be guaranteed in the data layer, in three layers.

1. **One row per intended send, enforced by a unique key.** Give `reminder_deliveries` a `UNIQUE (source_type, source_id, occurrence_key, channel)`. `occurrence_key` identifies the specific due instance, for example `2026-11-01` for a monthly bill. The scheduler upserts with `ON CONFLICT DO NOTHING`/`DO UPDATE`, so recomputing schedules can never create a second row for the same send. The in-app notification table gets the same key (or a FK to the delivery row with `UNIQUE`), and its insert uses `ON CONFLICT DO NOTHING`.
2. **Atomic claim with a lease.** The sweep claims work in a single statement, so it also works over the Neon HTTP driver, which has no interactive transactions:

   ```sql
   UPDATE reminder_deliveries
      SET status = 'sending', claimed_at = now(), attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM reminder_deliveries
       WHERE due_at <= now()
         AND (status = 'pending'
              OR (status = 'sending' AND claimed_at < now() - interval '10 minutes'))
       ORDER BY due_at
       LIMIT 100
       FOR UPDATE SKIP LOCKED)
   RETURNING *;
   ```

   `FOR UPDATE SKIP LOCKED` makes concurrent or duplicate sweeps take disjoint rows. The lease clause re-claims rows whose sweep crashed mid-send. A Postgres advisory lock is optional, since `SKIP LOCKED` already serialises per row. The Redis lock Vercel suggests is unnecessary here.
3. **Idempotent side effects keyed by the delivery row.** Send email with `Idempotency-Key: reminder-delivery/<id>`. A crash after Resend accepted the email but before `status = 'sent'` was written leads to a re-claim, and Resend returns the original response without re-sending, provided the retry happens within 24 h (the lease is 10 minutes). Then set `status = 'sent', sent_at = now()`. After N attempts, set `status = 'failed'` and surface it. Never retry blindly past 24 h.

Also: the sweep processes everything with `due_at <= now()` that has not been sent, not only "this tick's window". A dropped tick therefore delays reminders and never loses them. Add a staleness cutoff, for example skip-and-mark `expired` if more than 24 h late, so an outage doesn't produce a flood of stale "your appointment is in 2 hours" emails.

**Time zones.** Compute `due_at` in UTC at write time from the user's IANA zone, using a TZ-aware library, so the trigger itself is timezone-agnostic. Vercel Cron is UTC-only anyway. Recompute pending rows when the user changes zone or timing preference. Avoiding cron-level TZ also sidesteps the DST double/zero-fire that Inngest documents.

## Open decisions for the user

1. **Vercel plan.** Stay on Hobby and use QStash as the ticker ($0, one extra vendor), or pay $20/month for Pro and use Vercel Cron (no extra vendor, plus Pro's other benefits). Hobby is "non-commercial, personal use only", so it fits only while Adulting stays a personal app.
2. **Tick interval / lateness budget.** 15 minutes is the suggested default; it fits QStash free and keeps Neon Free well under its CU-hour allowance. Ticking every ≤5 minutes needs Neon's paid plan, or it will exhaust the free allowance.
