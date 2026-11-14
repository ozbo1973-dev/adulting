import { schema } from "@adulting/database";
import {
  maintenanceReminder,
  maintenanceReminderCycle,
  maintenanceReminderKind,
  maintenanceReminderSends,
  nextDue,
  withDefaults,
  type MaintenanceSchedule,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { householdOf } from "./households";
import { maintenanceStatusOf } from "./maintenance-status";
import { latestMileages } from "./mileages";
import { scheduleSends } from "./reminder-schedule";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

/** A Maintenance Item's schedule, with its Vehicle and whether that's archived, as its Reminders need. */
const remindedItemColumns = {
  id: schema.maintenanceItem.id,
  name: schema.maintenanceItem.name,
  repeat: schema.maintenanceItem.repeat,
  intervalMonths: schema.maintenanceItem.intervalMonths,
  intervalMiles: schema.maintenanceItem.intervalMiles,
  lastDoneDate: schema.maintenanceItem.lastDoneDate,
  lastDoneMileage: schema.maintenanceItem.lastDoneMileage,
  createdAt: schema.maintenanceItem.createdAt,
  dueDate: schema.maintenanceItem.dueDate,
  dueMileage: schema.maintenanceItem.dueMileage,
  vehicleId: schema.vehicle.id,
  vehicleName: schema.vehicle.name,
  archived: sql<boolean>`${schema.vehicle.archivedAt} is not null`.mapWith(Boolean),
};

type RemindedItem = MaintenanceSchedule & { id: string; createdAt: Date; name: string; vehicleId: string; vehicleName: string; archived: boolean };

/** The Maintenance Items matching `where`, with what their Reminders need. */
function remindedItems(db: Writer, where: SQL | undefined): Promise<RemindedItem[]> {
  return db
    .select(remindedItemColumns)
    .from(schema.maintenanceItem)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.maintenanceItem.vehicleId))
    .where(where);
}

/**
 * What the send `deliveryKey` of `item` says, or undefined once it no longer sends it: its Vehicle was archived, or it
 * has a new due point (completed, or set by hand), since the send was due.
 */
function itemReminderText(item: RemindedItem, deliveryKey: string): ReminderText | undefined {
  const next = nextDue(item);
  const kind = maintenanceReminderKind(deliveryKey);
  if (item.archived || next === undefined || kind === undefined) return undefined;
  if (!deliveryKey.startsWith(maintenanceReminderCycle(item.id, next))) return undefined;
  return maintenanceReminder({ name: item.name, vehicleName: item.vehicleName, kind, next });
}

/** Maintenance Items, as a Reminder Source. */
export const maintenanceReminderSource: ReminderSource = {
  column: "maintenanceItemId",
  kind: "Maintenance item",
  emailsOn: (preferences) => withDefaults(preferences).maintenanceReminderEmails,
  load: async (db, ids) =>
    new Map(
      (await remindedItems(db, inArray(schema.maintenanceItem.id, ids))).map((item) => [
        item.id,
        {
          link: `/vehicles/${item.vehicleId}#maintenance-item-${item.id}`,
          text: (deliveryKey) => itemReminderText(item, deliveryKey),
        },
      ]),
    ),
  dueStatuses: async (db, userId, ids) => {
    const household = await householdOf(db, userId);
    if (!household) return () => null;
    const items = await remindedItems(
      db,
      and(eq(schema.maintenanceItem.householdId, household.id), inArray(schema.maintenanceItem.id, ids)),
    );
    if (items.length === 0) return () => null;
    const statusOf = await maintenanceStatusOf(
      db,
      userId,
      items.map((item) => item.vehicleId),
    );
    const byId = new Map(
      items.flatMap((item) => {
        const status = statusOf(item);
        return status === "due_soon" || status === "overdue" ? [[item.id, status] as const] : [];
      }),
    );
    return (id) => byId.get(id) ?? null;
  },
};

/** Which of the Household's Maintenance Items to work out again: some of them, one Vehicle's, or every one. */
type ItemSelection = { itemIds: string[] } | { vehicleId: string } | "all";

/**
 * Works out the sends of some of the Household's Maintenance Items again, after they, their Vehicle, its mileage or
 * the preferences they go by change (see `maintenanceReminderSends`). With `reading`, a Mileage Reading or a Service Record
 * was entered, corrected or deleted, so the Vehicle's latest mileage counts too; otherwise only the dates do.
 *
 * A pending send an item no longer makes is dropped, as all of an archived Vehicle's are; a sent one is kept, so it
 * isn't sent twice. Without `reading`, a pending send already due is kept while its item still has the due point it's
 * for, as that write can't tell whether a reading made it due; with one, it's dropped too, so a reading corrected or
 * deleted before the next sweep takes back what it made due. Deleting an item deletes its sends with it.
 *
 * They're sent to everyone in the Household, each at the times their own preferences say.
 */
export async function scheduleMaintenanceReminders(
  db: Writer,
  householdId: string,
  which: ItemSelection,
  { reading }: { reading: boolean },
) {
  const items = await remindedItems(
    db,
    and(
      eq(schema.maintenanceItem.householdId, householdId),
      which === "all"
        ? undefined
        : "vehicleId" in which
          ? eq(schema.maintenanceItem.vehicleId, which.vehicleId)
          : inArray(schema.maintenanceItem.id, which.itemIds),
    ),
  );
  if (items.length === 0) return;
  const cycles = new Map(
    items.flatMap((item) => {
      const next = nextDue(item);
      return item.archived || next === undefined ? [] : [[item.id, maintenanceReminderCycle(item.id, next)] as const];
    }),
  );
  const mileages = reading
    ? await latestMileages(db, [...new Set(items.filter((item) => !item.archived).map((item) => item.vehicleId))])
    : new Map<string, number | null>();
  await scheduleSends(db, householdId, {
    column: "maintenanceItemId",
    records: items,
    sendsFor: (item, { preferences }, { now, dueAfter }) =>
      item.archived
        ? []
        : maintenanceReminderSends(item, {
            now,
            timeZone: preferences.timeZone,
            sendTime: preferences.reminderSendTime,
            window: { days: preferences.dueSoonDays, miles: preferences.dueSoonMiles },
            mileage: mileages.get(item.vehicleId) ?? null,
            dueAfter,
          }),
    catchesUp: true,
    // Kept while its item still has the due point it's for, unless a reading says when.
    keepsDue: (row, item) => {
      const cycle = cycles.get(item.id);
      return !reading && cycle !== undefined && row.deliveryKey.startsWith(cycle);
    },
    movesDue: reading,
    passesOverDueBeforeJoining: true,
  });
}
