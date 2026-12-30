import type { Database } from "@adulting/database";
import { Hono } from "hono";
import type { Auth } from "./auth";
import type { AppMailer } from "./email";
import type { ReminderMailer } from "./reminder-email";
import { requireSession } from "./middleware/require-session";
import { accountsRoutes } from "./routes/accounts";
import { adminAreaRoutes } from "./routes/admin";
import { appointmentsRoutes } from "./routes/appointments";
import { balanceSnapshotsRoutes } from "./routes/balance-snapshots";
import { baselineRoutes } from "./routes/baseline";
import { budgetRoutes } from "./routes/budget";
import { budgetMonthsRoutes } from "./routes/budget-months";
import { calendarsRoutes } from "./routes/calendars";
import { categoriesRoutes } from "./routes/categories";
import { collectionsRoutes } from "./routes/collections";
import { connectedAccountsRoutes } from "./routes/connected-accounts";
import { dashboardRoutes } from "./routes/dashboard";
import { dueDatesRoutes } from "./routes/due-dates";
import { feedbackRoutes } from "./routes/feedback";
import { healthRoutes } from "./routes/health";
import { householdRoutes } from "./routes/household";
import { investmentsRoutes } from "./routes/investments";
import { maintenanceItemsRoutes } from "./routes/maintenance-items";
import { meRoutes } from "./routes/me";
import { mileageReadingsRoutes } from "./routes/mileage-readings";
import { netWorthRoutes } from "./routes/net-worth";
import { preferencesRoutes } from "./routes/preferences";
import { reminderSweepRoutes, type QStashSigningKeys } from "./routes/reminder-sweep";
import { remindersRoutes } from "./routes/reminders";
import { serviceRecordsRoutes } from "./routes/service-records";
import { refuseDuringSupportAccess } from "./support-access-limits";
import { supportAccessRoutes } from "./routes/support-access";
import { supportAccessNoticeRoutes } from "./routes/support-access-notice";
import { supportAccessSessionRoutes } from "./routes/support-access-session";
import { transactionsRoutes } from "./routes/transactions";
import { transfersRoutes } from "./routes/transfers";
import { vehiclesRoutes } from "./routes/vehicles";
import { yearTotalsRoutes } from "./routes/year-totals";

export type AppDeps = {
  /** Resolved per request so the database is only connected once it is needed. */
  getDb: () => Database;
  getAuth: () => Auth;
  /** QStash's signing keys, which the reminder sweep checks its requests against; without them it can't be triggered. */
  getQStashSigningKeys?: () => QStashSigningKeys | undefined;
  /** Without it, as without the signing keys, the reminder sweep can't be triggered. */
  getReminderMailer?: () => ReminderMailer;
  /** What Household invites, and word of a Partner's removal, are emailed with. */
  getAppMailer: () => AppMailer;
  /** Whether Google Calendar is switched on; off, its endpoints answer 404 and no account is labelled for calendars. */
  isGoogleCalendarEnabled?: () => boolean;
  /** Whether Outlook calendars are switched on; off, likewise for Microsoft accounts. */
  isOutlookCalendarEnabled?: () => boolean;
};

export function createApp(deps: AppDeps) {
  const v1 = new Hono()
    // Public so uptime checks can reach it; it reveals only whether the database answers.
    // Registered before the session middleware, so it answers without reaching it.
    .route("/health", healthRoutes(deps))
    // Public too, for QStash, which signs each request instead.
    .route("/reminder-sweep", reminderSweepRoutes(deps))
    // For Administrators, who have no Household, so it's ahead of the Household-scoped session check; it has its own.
    .route("/admin", adminAreaRoutes(deps))
    .use(requireSession(deps.getAuth, deps.getDb))
    .route("/me", meRoutes(deps))
    .route("/dashboard", dashboardRoutes(deps))
    .route("/connected-accounts", connectedAccountsRoutes(deps))
    .route("/preferences", preferencesRoutes(deps))
    .route("/support-access", supportAccessRoutes(deps))
    .route("/support-access-session", supportAccessSessionRoutes(deps))
    .route("/support-access-notice", supportAccessNoticeRoutes(deps))
    .route("/feedback", feedbackRoutes(deps))
    .route("/household", householdRoutes(deps))
    .route("/calendars", calendarsRoutes(deps))
    .route("/budget", budgetRoutes(deps))
    .route("/collections", collectionsRoutes(deps))
    .route("/accounts", accountsRoutes(deps))
    .route("/balance-snapshots", balanceSnapshotsRoutes(deps))
    .route("/baseline", baselineRoutes(deps))
    .route("/categories", categoriesRoutes(deps))
    .route("/budget-months", budgetMonthsRoutes(deps))
    .route("/transactions", transactionsRoutes(deps))
    .route("/transfers", transfersRoutes(deps))
    .route("/due-dates", dueDatesRoutes(deps))
    .route("/net-worth", netWorthRoutes(deps))
    .route("/investments", investmentsRoutes(deps))
    .route("/year-totals", yearTotalsRoutes(deps))
    .route("/vehicles", vehiclesRoutes(deps))
    .route("/mileage-readings", mileageReadingsRoutes(deps))
    .route("/maintenance-items", maintenanceItemsRoutes(deps))
    .route("/service-records", serviceRecordsRoutes(deps))
    .route("/appointments", appointmentsRoutes(deps))
    .route("/reminders", remindersRoutes(deps));

  return (
    new Hono()
      // Ahead of everything, Better Auth's endpoints included: what an Administrator using Support Access can't do.
      .use("/api/*", refuseDuringSupportAccess(deps.getAuth))
      .on(["GET", "POST"], "/api/auth/*", (c) => deps.getAuth().handler(c.req.raw))
      .route("/api/v1", v1)
  );
}

export type AppType = ReturnType<typeof createApp>;
