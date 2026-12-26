import { schema, type Database } from "@adulting/database";
import { formatInstantIn } from "@adulting/shared";
import { and, eq } from "drizzle-orm";
import { sendNotices, type AppMailer } from "./email";
import { getPreferences } from "./preferences";
import type { SupportAccessSession } from "./support-access-sessions";
import type { Writer } from "./writer";

/*
 * When an Administrator starts a Support Access session, the user gets an email and, on their next page load, a banner
 * they can dismiss. Neither is a Reminder.
 */

/** `at` is when the Administrator started the session. */
export type SupportAccessUse = { user: { id: string; email: string }; administratorName: string; at: Date };

/** Dismissing the banner names `at`. `when` is `at` as the email gave it, in the user's time zone. */
export type SupportAccessNotice = { administratorName: string; at: Date; when: string };

/** Pass the transaction the session's start is recorded in. */
export async function noteSupportAccessUsed(db: Writer, { user, administratorName, at }: SupportAccessUse) {
  await db
    .update(schema.user)
    .set({ supportAccessUsedAt: at, supportAccessUsedBy: administratorName })
    .where(eq(schema.user.id, user.id));
}

/** Not shown in a Support Access session: it's for the user, not the Administrator using Adulting as them. */
export async function supportAccessNoticeFor(
  db: Database,
  { user, session }: SupportAccessSession,
): Promise<SupportAccessNotice | null> {
  if (session.impersonatedBy) return null;
  const [row] = await db
    .select({ at: schema.user.supportAccessUsedAt, administratorName: schema.user.supportAccessUsedBy })
    .from(schema.user)
    .where(eq(schema.user.id, user.id));
  if (!row?.at || row.administratorName === null) return null;
  const { timeZone } = await getPreferences(db, user.id);
  return { administratorName: row.administratorName, at: row.at, when: formatInstantIn(row.at, timeZone) };
}

/** A later session's banner, started since the one for `at` was shown, isn't dismissed with it. */
export async function dismissSupportAccessNotice(db: Database, userId: string, at: Date) {
  await db
    .update(schema.user)
    .set({ supportAccessUsedAt: null, supportAccessUsedBy: null })
    .where(and(eq(schema.user.id, userId), eq(schema.user.supportAccessUsedAt, at)));
}

/** A failure is logged: the session has started either way. */
export async function sendSupportAccessUsedEmail(
  db: Database,
  mail: AppMailer,
  { user, administratorName, at }: SupportAccessUse,
) {
  const { timeZone } = await getPreferences(db, user.id);
  const email = {
    to: user.email,
    subject: "An Administrator used your Adulting Support Access",
    text: `${administratorName}, an Administrator of Adulting, started using Adulting as you at ${formatInstantIn(at, timeZone)}, with the Support Access you switched on.

They can do what you can, except change how you sign in or who is in your Household. You can switch Support Access off in Settings at any time:

${mail.appUrl}/settings
`,
  };
  await sendNotices(mail, [email], "about Support Access being used");
}
