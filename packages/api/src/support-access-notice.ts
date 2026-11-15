import { schema, type Database } from "@adulting/database";
import { and, eq } from "drizzle-orm";
import type { InviteMail } from "./household-invites";
import { getPreferences } from "./preferences";
import type { SupportAccessSession } from "./support-access-sessions";
import type { Writer } from "./writer";

/*
 * Telling a user their Support Access was used: when an Administrator starts a Support Access session, the user gets
 * an email and, on their next page load, a banner they can dismiss. Neither is a Reminder.
 */

/** The user whose Support Access was used, the Administrator who used it (by name), and when they started. */
export type SupportAccessUse = { user: { id: string; email: string }; administratorName: string; at: Date };

/**
 * What the banner says: who used the user's Support Access, and when they started, `at`, which dismissing it names.
 * `when` is that time as the email gave it, in the user's time zone.
 */
export type SupportAccessNotice = { administratorName: string; at: Date; when: string };

/** Keeps the banner for `use`, replacing any earlier one. Pass the transaction the session's start is recorded in. */
export async function noteSupportAccessUsed(db: Writer, { user, administratorName, at }: SupportAccessUse) {
  await db.update(schema.user).set({ supportAccessUsedAt: at, supportAccessUsedBy: administratorName }).where(eq(schema.user.id, user.id));
}

/**
 * The banner the signed-in user is shown, or null if there's none to show. It isn't shown in a Support Access session:
 * it's for the user, not the Administrator using Adulting as them.
 */
export async function supportAccessNoticeFor(db: Database, { user, session }: SupportAccessSession): Promise<SupportAccessNotice | null> {
  if (session.impersonatedBy) return null;
  const [row] = await db
    .select({ at: schema.user.supportAccessUsedAt, administratorName: schema.user.supportAccessUsedBy })
    .from(schema.user)
    .where(eq(schema.user.id, user.id));
  if (!row?.at || row.administratorName === null) return null;
  const { timeZone } = await getPreferences(db, user.id);
  return { administratorName: row.administratorName, at: row.at, when: asTheUserReadsIt(row.at, timeZone) };
}

/**
 * Dismisses the user's banner, the one shown for the session started `at`. A later session's banner, started since it
 * was shown, isn't dismissed with it.
 */
export async function dismissSupportAccessNotice(db: Database, userId: string, at: Date) {
  await db
    .update(schema.user)
    .set({ supportAccessUsedAt: null, supportAccessUsedBy: null })
    .where(and(eq(schema.user.id, userId), eq(schema.user.supportAccessUsedAt, at)));
}

/** The time `at` as the user reads it: in their time zone if they've chosen one, else UTC. */
function asTheUserReadsIt(at: Date, timeZone: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone: timeZone ?? "UTC",
  }).format(at);
}

/** Emails the user that their Support Access was used. A failure is logged: the session has started either way. */
export async function sendSupportAccessUsedEmail(db: Database, mail: InviteMail, { user, administratorName, at }: SupportAccessUse) {
  try {
    const { timeZone } = await getPreferences(db, user.id);
    await mail.sendEmail({
      to: user.email,
      subject: "An Administrator used your Adulting Support Access",
      text: `${administratorName}, an Administrator of Adulting, started using Adulting as you at ${asTheUserReadsIt(at, timeZone)}, with the Support Access you switched on.

They can do what you can, except change how you sign in or who is in your Household. You can switch Support Access off in Settings at any time:

${mail.appUrl}/settings
`,
    });
  } catch (error) {
    console.error("Couldn't email about Support Access being used", error);
  }
}
