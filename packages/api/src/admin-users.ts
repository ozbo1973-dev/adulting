import { schema, type Database } from "@adulting/database";
import type { AdminUserFilter } from "@adulting/validation";
import { and, asc, eq, ilike, isNull, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ADMINISTRATOR_ROLE } from "./administrators";
import { containing } from "./list-filters";
import { supportAccessAt } from "./support-access";

/** A user as the admin Users list shows them. Administrators are never one. */
export type AdminUser = {
  id: string;
  name: string;
  email: string;
  /** Their Household, known by its Owner's name; null for a user not in one. */
  household: { id: string; ownerName: string | null } | null;
  /** Their role in that Household; null when there's none. */
  role: schema.HouseholdRole | null;
  /** When they signed up. */
  joinedAt: Date;
  /** Null if they never have. */
  lastSignedInAt: Date | null;
  /** When their Support Access ends while it's on; null while it's off. */
  supportAccessEndsAt: Date | null;
};

/**
 * Every user by name, or those whose name or email contains `search` in any case. Our own query, not the `admin`
 * plugin's (ADR 0007).
 */
export async function listUsers(db: Database, { search }: AdminUserFilter = {}, now = new Date()): Promise<AdminUser[]> {
  const { user, householdMember } = schema;
  const owner = alias(householdMember, "owner_member");
  const ownerUser = alias(user, "owner_user");
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      householdId: householdMember.householdId,
      ownerName: ownerUser.name,
      role: householdMember.role,
      joinedAt: user.createdAt,
      lastSignedInAt: user.lastSignedInAt,
      supportAccessEndsAt: user.supportAccessEndsAt,
    })
    .from(user)
    .leftJoin(householdMember, eq(householdMember.userId, user.id))
    .leftJoin(owner, and(eq(owner.householdId, householdMember.householdId), eq(owner.role, "owner")))
    .leftJoin(ownerUser, eq(ownerUser.id, owner.userId))
    .where(
      and(
        or(isNull(user.role), ne(user.role, ADMINISTRATOR_ROLE)),
        search ? or(ilike(user.name, containing(search)), ilike(user.email, containing(search))) : undefined,
      ),
    )
    .orderBy(asc(user.name), asc(user.email));
  return rows.map(({ householdId, ownerName, supportAccessEndsAt, ...row }) => ({
    ...row,
    supportAccessEndsAt: supportAccessAt(supportAccessEndsAt, now),
    household: householdId ? { id: householdId, ownerName } : null,
  }));
}

/** Notes that `userId` signed in `at`, for the Users list: their session rows go at sign-out, so can't tell it. */
export async function recordSignIn(db: Database, userId: string, at: Date) {
  await db.update(schema.user).set({ lastSignedInAt: at }).where(eq(schema.user.id, userId));
}
