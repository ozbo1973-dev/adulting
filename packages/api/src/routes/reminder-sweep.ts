import { Receiver } from "@upstash/qstash";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { sweepReminders } from "../reminders";

/** The keys QStash signs its requests with: the current one, and the next one it rotates to. */
export type QStashSigningKeys = { currentSigningKey: string; nextSigningKey: string };

/**
 * The reminder sweep, which QStash calls every 15 minutes. It's public, as QStash has no session, so it answers
 * only a request QStash signed (`Upstash-Signature`, over the body, unexpired); it can't be triggered at all until
 * the signing keys and the mailer are configured. In local dev, `pnpm reminders:sweep` runs it instead.
 */
export function reminderSweepRoutes({ getDb, getQStashSigningKeys, getReminderMailer }: AppDeps) {
  return new Hono().post("/", async (c) => {
    const keys = getQStashSigningKeys?.();
    const mailer = getReminderMailer?.();
    if (!keys || !mailer) return c.json({ error: "sweep_not_configured" } as const, 503);
    // devMode off: QStash's local dev server keys never count, whatever QSTASH_DEV says.
    const receiver = new Receiver({ ...keys, devMode: false });
    const body = await c.req.text();
    // The URL isn't checked: behind Vercel's proxy the request's URL may not be the one QStash was given.
    const verified = await receiver
      .verify({ signature: c.req.header("upstash-signature") ?? "", body })
      .catch(() => false);
    if (!verified) return c.json({ error: "invalid_signature" } as const, 401);
    return c.json(await sweepReminders(getDb(), mailer), 200);
  });
}
