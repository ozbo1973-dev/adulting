import type { Database } from "@adulting/database";
import {
  calendarDateIn,
  monthOf,
  staleMileageDays,
  type DatedMileage,
  type DueStatus,
  type NextDue,
} from "@adulting/shared";
import { listNextAppointments, type Appointment } from "./appointments";
import { isFailure } from "./failure";
import { listMaintenanceItems } from "./maintenance-items";
import { getMonthlySummary } from "./monthly-summary";
import { getNetWorth } from "./net-worth";
import { getPreferences } from "./preferences";
import { listUnreadReminders, unreadReminderCount, type Reminder } from "./reminders";
import { listVehicles } from "./vehicles";

/** How many upcoming Appointments, and unread Reminders, the dashboard shows; the rest are a link away. */
export const DASHBOARD_LIST_MAX = 5;

/** The statuses the dashboard calls out, in the order it lists them: Overdue first. */
const CALLED_OUT = ["overdue", "due_soon"] as const satisfies readonly DueStatus[];

/** A Maintenance Item the dashboard calls out: one Due Soon or Overdue. */
export type DashboardItem = { id: string; name: string; status: (typeof CALLED_OUT)[number]; nextDue: NextDue | null };

/** An active Vehicle with Maintenance Items Due Soon or Overdue, the Overdue first. */
export type DashboardVehicle = { id: string; name: string; items: DashboardItem[] };

/** An active Vehicle whose latest reading is stale, `days` old. */
export type StaleMileage = { vehicleId: string; name: string; latestMileage: DatedMileage; days: number };

/** The signed-in landing page: what needs the user's attention across their finances, Vehicles and Appointments. */
export type Dashboard = {
  /** The user's calendar date ("YYYY-MM-DD"), in their time zone (UTC until they save one). */
  today: string;
  /** The user's time zone, or null until they save one. */
  timeZone: string | null;
  finance: {
    /** This month ("YYYY-MM"). */
    month: string;
    /** Whether the user has any Accounts; a fresh account has none, and so no finances to show. */
    hasAccounts: boolean;
    /** This Budget Month's income, expenses and savings; null until the month is started. */
    monthSummary: { incomeCents: number; expenseCents: number; savingsCents: number } | null;
    /** Estimated net worth at the end of this month; null until some Account has a balance. */
    netWorth: { assetsCents: number; debtCents: number; netWorthCents: number; changeCents: number } | null;
  };
  vehicles: {
    /** Whether the user has any active Vehicles. Archived ones are left off the dashboard. */
    hasVehicles: boolean;
    due: DashboardVehicle[];
    staleMileage: StaleMileage[];
  };
  /**
   * Appointments yet to start, soonest first, leaving out cancelled and done ones and those for archived Vehicles;
   * at most DASHBOARD_LIST_MAX.
   */
  appointments: Appointment[];
  /** The latest of the user's unread Reminders, at most DASHBOARD_LIST_MAX, and how many are unread in all. */
  reminders: { unreadCount: number; unread: Reminder[] };
};

async function financeOf(db: Database, userId: string, month: string): Promise<Dashboard["finance"]> {
  const [summary, netWorth] = await Promise.all([
    getMonthlySummary(db, userId, month),
    getNetWorth(db, userId, { month }),
  ]);
  return {
    month,
    hasAccounts: netWorth.accounts.length > 0,
    monthSummary: isFailure(summary)
      ? null
      : { incomeCents: summary.incomeCents, expenseCents: summary.expenseCents, savingsCents: summary.savingsCents },
    netWorth: netWorth.accounts.every((account) => account.balanceCents === null)
      ? null
      : {
          assetsCents: netWorth.assetsCents,
          debtCents: netWorth.debtCents,
          netWorthCents: netWorth.netWorthCents,
          changeCents: netWorth.change.netWorthCents,
        },
  };
}

async function vehiclesOf(db: Database, userId: string, today: string): Promise<Dashboard["vehicles"]> {
  const [vehicles, items] = await Promise.all([
    listVehicles(db, userId, { archived: false }),
    listMaintenanceItems(db, userId, {}),
  ]);
  const due = vehicles.flatMap((vehicle) => {
    const dueItems: DashboardItem[] = [];
    for (const status of CALLED_OUT) {
      for (const item of items) {
        if (item.vehicleId === vehicle.id && item.status === status) {
          dueItems.push({ id: item.id, name: item.name, status, nextDue: item.nextDue });
        }
      }
    }
    return dueItems.length === 0 ? [] : [{ id: vehicle.id, name: vehicle.name, items: dueItems }];
  });
  const staleMileage = vehicles.flatMap(({ id, name, latestMileage }) => {
    if (latestMileage === null) return [];
    const days = staleMileageDays(latestMileage, today);
    return days === undefined ? [] : [{ vehicleId: id, name, latestMileage, days }];
  });
  return { hasVehicles: vehicles.length > 0, due, staleMileage };
}

/** The user's dashboard, as of now in their time zone. */
export async function getDashboard(db: Database, userId: string): Promise<Dashboard> {
  const { timeZone } = await getPreferences(db, userId);
  const today = calendarDateIn(timeZone ?? "UTC");
  const [finance, vehicles, appointments, unreadCount, unread] = await Promise.all([
    financeOf(db, userId, monthOf(today)),
    vehiclesOf(db, userId, today),
    listNextAppointments(db, userId, DASHBOARD_LIST_MAX),
    unreadReminderCount(db, userId),
    listUnreadReminders(db, userId, DASHBOARD_LIST_MAX),
  ]);
  return { today, timeZone, finance, vehicles, appointments, reminders: { unreadCount, unread } };
}
