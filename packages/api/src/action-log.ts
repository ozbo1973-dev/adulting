import { schema, type Database } from "@adulting/database";
import { desc } from "drizzle-orm";
import { z } from "zod";
import type { Writer } from "./writer";

/**
 * Each Administrator act adds its own kind here, and the admin area's wording for it
 * (`apps/web/src/app/admin/actions/page.tsx`).
 */
const ADMINISTRATOR_ACTION_KINDS = [
  "added_administrator",
  "started_support_access",
  "ended_support_access",
  "made_owner",
  "deleted_user",
  "deleted_household",
  "removed_administrator",
  "reset_two_factor",
] as const;

export type AdministratorActionKind = (typeof ADMINISTRATOR_ACTION_KINDS)[number];

/** A stored `action` that isn't a known kind is refused rather than shown as one. */
const actionKind = z.enum(ADMINISTRATOR_ACTION_KINDS);

export type ActingAdministrator = { id: string; email: string };

/** `label` is how the log names the subject: an email, or a Household's description. */
export type ActionSubject = { label: string; id?: string };

export type LoggedAction = {
  id: string;
  /** As it was then. */
  administratorEmail: string;
  action: AdministratorActionKind;
  subject: string;
  at: Date;
};

/** Pass the transaction the act itself runs in, so the entry is kept exactly when the act is. */
export async function recordAction(
  db: Writer,
  by: ActingAdministrator,
  action: AdministratorActionKind,
  subject: ActionSubject,
) {
  await db.insert(schema.administratorAction).values({
    administratorId: by.id,
    administratorEmail: by.email,
    action,
    subject: subject.label,
    subjectId: subject.id,
    at: new Date(),
  });
}

export const ACTION_LOG_LIMIT = 500;

/** Newest first, in the order the entries were made (`seq`), as several can be made in one instant. */
export async function listActions(db: Database): Promise<LoggedAction[]> {
  const action = schema.administratorAction;
  const rows = await db
    .select({
      id: action.id,
      administratorEmail: action.administratorEmail,
      action: action.action,
      subject: action.subject,
      at: action.at,
    })
    .from(action)
    .orderBy(desc(action.seq))
    .limit(ACTION_LOG_LIMIT);
  return rows.map((row) => ({ ...row, action: actionKind.parse(row.action) }));
}
