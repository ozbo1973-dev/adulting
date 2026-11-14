import type { Database } from "@adulting/database";
import { seedAppointments } from "./appointments";
import { seedBalanceSnapshots } from "./balance-snapshots";
import { seedBaseline } from "./baseline";
import { seedBudget } from "./budget";
import { seedArchivedCategory, seedBudgetMonths } from "./budget-months";
import { DEMO_USER, resetDemoUser } from "./demo-user";
import { callerFor, type Caller } from "../households";
import { seedDueDates } from "./due-dates";
import { seedProfile } from "./profile";
import { seedReminders } from "./reminders";
import { seedTransactions } from "./transactions";
import { seedTransfers } from "./transfers";
import { seedVehicles } from "./vehicles";

export { DEMO_USER } from "./demo-user";

/** What each module's seed part gets: the demo user and their Household to own its data, and the day the seed runs. */
export type SeedContext = {
  db: Database;
  userId: string;
  householdId: string;
  /** The demo user as their Household's Owner, for the module functions that take who's asking. */
  caller: Caller;
  /** Local midnight of the day the seed runs; work every seeded date out from this. */
  today: Date;
  /** The month ("YYYY-MM") `today` is in. */
  thisMonth: string;
};

export type SeedPart = (context: SeedContext) => Promise<void>;

/**
 * One part per module, each in its own file, run in order (later parts may rely on earlier ones' data).
 * A part creates its data through the module's own create functions, the ones `/api/v1` uses.
 */
const parts: SeedPart[] = [
  seedProfile,
  seedBudget,
  seedBalanceSnapshots,
  seedBudgetMonths,
  seedBaseline,
  seedTransactions,
  seedArchivedCategory,
  seedTransfers,
  seedDueDates,
  seedVehicles,
  seedAppointments,
  seedReminders,
];

/** `secret` is the BETTER_AUTH_SECRET the app runs with. */
export async function seed({ db, secret, today }: { db: Database; secret: string; today: Date }) {
  const userId = await resetDemoUser(db, secret);
  const caller = await callerFor(db, { id: userId, name: DEMO_USER.name });
  const { householdId } = caller;
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  for (const part of parts) await part({ db, userId, householdId, caller, today, thisMonth });
}
