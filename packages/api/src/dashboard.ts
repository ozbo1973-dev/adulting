import type { Database } from "@adulting/database";
import {
  isInvestmentType,
  lastDayOf,
  monthOf,
  planVsActual,
  staleMileageDays,
  type DatedMileage,
  type DueStatus,
  type NextDue,
} from "@adulting/shared";
import { listNextAppointments, type Appointment } from "./appointments";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere } from "./budget";
import { getBudgetMonth } from "./budget-months";
import { listCategories } from "./categories";
import { dashboardDueDates, type DashboardDueDate } from "./dashboard-due-dates";
import { listDueDates } from "./due-dates";
import { effectivePreferences } from "./effective-preferences";
import type { Caller } from "./households";
import { isFailure } from "./failure";
import { investmentsMonthEnd, type InvestmentsMonthEnd } from "./investments";
import { listMaintenanceItems } from "./maintenance-items";
import { monthEndSeries, type MonthEndPoint } from "./month-end-series";
import { getMonthlySummary } from "./monthly-summary";
import { monthNetWorth } from "./net-worth";
import { listUnreadReminders, unreadReminderCount, type Reminder } from "./reminders";
import { listVehicles } from "./vehicles";

/** How many upcoming Appointments, and unread Reminders, the dashboard shows; the rest are a link away. */
const DASHBOARD_LIST_MAX = 5;

/** The statuses the dashboard calls out, in the order it lists them: Overdue first. */
const CALLED_OUT = ["overdue", "due_soon"] as const satisfies readonly DueStatus[];

/** A Maintenance Item the dashboard calls out: one Due Soon or Overdue. */
export type DashboardItem = { id: string; name: string; status: (typeof CALLED_OUT)[number]; nextDue: NextDue | null };

/** One type of Category's planned and actual totals for a Budget Month, in cents. */
export type PlannedAgainstActual = { plannedCents: number; actualCents: number };

/** A Budget Month's income and expense, each planned against actual. */
export type BudgetPlan = { income: PlannedAgainstActual; expense: PlannedAgainstActual };

/** An active Vehicle with Maintenance Items Due Soon or Overdue, the Overdue first. */
export type DashboardVehicle = { id: string; name: string; items: DashboardItem[] };

/** An active Vehicle whose latest reading is stale, `days` old. */
export type StaleMileage = { vehicleId: string; name: string; latestMileage: DatedMileage; days: number };

/**
 * The signed-in landing page: what needs the user's attention across their finances, Due Dates, Vehicles and
 * Appointments.
 */
export type Dashboard = {
  /** The user's calendar date ("YYYY-MM-DD"), in their time zone (UTC until they save one). */
  today: string;
  /** The user's time zone (UTC until they save one). */
  timeZone: string;
  finance: {
    /** This month ("YYYY-MM"). */
    month: string;
    /** Whether the user has any Accounts; a fresh account has none, and so no finances to show. */
    hasAccounts: boolean;
    /**
     * This Budget Month's income, expenses and savings, and its `plan`: income and expense planned (every
     * Category's planned amount this month, archived ones included) against actual (the sum of this month's
     * Transactions), over the whole Budget. Null until the month is started.
     */
    monthSummary: {
      incomeCents: number;
      expenseCents: number;
      savingsCents: number;
      plan: BudgetPlan;
    } | null;
    /** Estimated net worth at the end of this month; null until some Account has a balance. */
    netWorth: { assetsCents: number; debtCents: number; netWorthCents: number; changeCents: number } | null;
    /**
     * Net worth at each of up to the last 12 month-ends, ending this month's, over every Collection; empty until
     * some Account has a balance.
     */
    netWorthSeries: MonthEndPoint[];
    /**
     * The investment, retirement and insurance Accounts' total at the end of this month, over every Collection, and
     * its change since last month's end; null until one of them has a balance.
     */
    investments: InvestmentsMonthEnd | null;
    /**
     * The investment, retirement and insurance Accounts' total at each of up to the last 12 month-ends, ending this
     * month's, over every Collection; empty until one of them has a balance.
     */
    investmentsSeries: MonthEndPoint[];
  };
  dueDates: {
    /** Whether the user has any Due Dates. */
    hasDueDates: boolean;
    /** Those Overdue or Due Soon today, the Overdue first, each earliest date first; all of them. */
    due: DashboardDueDate[];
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

function planOf(compared: ReturnType<typeof planVsActual>): BudgetPlan {
  const totals = ({ plannedCents, actualCents }: PlannedAgainstActual) => ({ plannedCents, actualCents });
  return { income: totals(compared.income), expense: totals(compared.expense) };
}

/** Every one of the Household's Accounts, each with its Balance Snapshots up to the end of `month`. */
async function accountsUpTo(db: Database, householdId: string, month: string) {
  const accounts = await accountsWhere(db, householdId);
  return withSnapshotsUpTo(
    db,
    accounts.map(({ id, name, type }) => ({ id, name, type })),
    lastDayOf(month),
  );
}

async function financeOf(db: Database, householdId: string, month: string): Promise<Dashboard["finance"]> {
  const [summary, budgetMonth, categories, accounts] = await Promise.all([
    getMonthlySummary(db, householdId, month),
    getBudgetMonth(db, householdId, month),
    listCategories(db, householdId),
    accountsUpTo(db, householdId, month),
  ]);
  // One read of the Accounts and their snapshots, for every figure here; the Net Worth and Investments pages read the
  // same ones and work them out the same ways.
  const netWorth = monthNetWorth(accounts, month);
  return {
    month,
    hasAccounts: accounts.length > 0,
    monthSummary:
      isFailure(summary) || budgetMonth === undefined
        ? null
        : {
            incomeCents: summary.incomeCents,
            expenseCents: summary.expenseCents,
            savingsCents: summary.savingsCents,
            plan: planOf(planVsActual({ categories, plan: budgetMonth.categories, actuals: budgetMonth.actuals })),
          },
    netWorth: netWorth.accounts.every((account) => account.balanceCents === null)
      ? null
      : {
          assetsCents: netWorth.assetsCents,
          debtCents: netWorth.debtCents,
          netWorthCents: netWorth.netWorthCents,
          changeCents: netWorth.change.netWorthCents,
        },
    netWorthSeries: monthEndSeries(accounts, month),
    investments: investmentsMonthEnd(accounts, month),
    investmentsSeries: monthEndSeries(
      accounts.filter((account) => isInvestmentType(account.type)),
      month,
    ),
  };
}

async function dueDatesOf(db: Database, caller: Caller): Promise<Dashboard["dueDates"]> {
  const dueDates = await listDueDates(db, caller);
  return { hasDueDates: dueDates.length > 0, due: dashboardDueDates(dueDates) };
}

async function vehiclesOf(db: Database, caller: Caller, today: string): Promise<Dashboard["vehicles"]> {
  const [vehicles, items] = await Promise.all([
    listVehicles(db, caller, { archived: false }),
    listMaintenanceItems(db, caller, {}),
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
export async function getDashboard(db: Database, caller: Caller): Promise<Dashboard> {
  const { userId, householdId } = caller;
  const { timeZone, today } = await effectivePreferences(db, userId);
  const [finance, dueDates, vehicles, appointments, unreadCount, unread] = await Promise.all([
    financeOf(db, householdId, monthOf(today)),
    dueDatesOf(db, caller),
    vehiclesOf(db, caller, today),
    listNextAppointments(db, caller, DASHBOARD_LIST_MAX),
    unreadReminderCount(db, userId),
    listUnreadReminders(db, userId, DASHBOARD_LIST_MAX),
  ]);
  return { today, timeZone, finance, dueDates, vehicles, appointments, reminders: { unreadCount, unread } };
}
