import { schema } from "@adulting/database";
import {
  DEFAULT_DUE_SOON_WINDOW,
  DEFAULT_MAINTENANCE_REMINDER_EMAILS,
  DEFAULT_REMINDER_SEND_TIME,
  maintenanceReminder,
  maintenanceReminderCycle,
  maintenanceReminderKind,
  maintenanceReminderSends,
  nextDue,
  type MaintenanceSchedule,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, gt, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { maintenanceStatusOf } from "./maintenance-status";
import { latestMileages } from "./mileages";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

/** A Maintenance Item's schedule, with its Vehicle and whether that's archived, as its Reminders need. */
const remindedItemColumns = {
  id: schema.maintenanceItem.id,
  name: schema.maintenanceItem.name,
  repeat: schema.maintenanceItem.repeat,
  intervalMonths: schema.maintenanceItem.intervalMonths,
  intervalMiles: schema.maintenanceItem.intervalMiles,
  lastDoneDate: schema.maintenanceItem.lastDoneDate,
  lastDoneMileage: schema.maintenanceItem.lastDoneMileage,
  dueDate: schema.maintenanceItem.dueDate,
  dueMileage: schema.maintenanceItem.dueMileage,
  vehicleId: schema.vehicle.id,
  vehicleName: schema.vehicle.name,
  archived: sql<boolean>`${schema.vehicle.archivedAt} is not null`.mapWith(Boolean),
};

type RemindedItem = MaintenanceSchedule & { id: string; name: string; vehicleId: string; vehicleName: string; archived: boolean };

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
  emailsOn: (preferences) => preferences?.maintenanceReminderEmails ?? DEFAULT_MAINTENANCE_REMINDER_EMAILS,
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
    const items = await remindedItems(
      db,
      and(eq(schema.maintenanceItem.userId, userId), inArray(schema.maintenanceItem.id, ids)),
    );
    if (items.length === 0) return new Map();
    const statusOf = await maintenanceStatusOf(
      db,
      userId,
      items.map((item) => item.vehicleId),
    );
    return new Map(
      items.flatMap((item) => {
        const status = statusOf(item);
        return status === "due_soon" || status === "overdue" ? [[item.id, status] as const] : [];
      }),
    );
  },
};

/** Which of the user's Maintenance Items to work out again: some of them, one Vehicle's, or every one. */
export type ItemSelection = { itemIds: string[] } | { vehicleId: string } | "all";

/**
 * Works out the sends of some of the user's Maintenance Items again, after they, their Vehicle, its mileage or the
 * user's preferences change (see `maintenanceReminderSends`). With `reading`, a Mileage Reading or a Service Record
 * was entered, corrected or deleted, so the Vehicle's latest mileage counts too; otherwise only the dates do.
 *
 * A pending send an item no longer makes is dropped, as all of an archived Vehicle's are; a sent one is kept, so it
 * isn't sent twice. Without `reading`, a pending send already due is kept while its item still has the due point it's
 * for, as that write can't tell whether a reading made it due; with one, it's dropped too, so a reading corrected or
 * deleted before the next sweep takes back what it made due. Deleting an item deletes its sends with it.
 */
export async function scheduleMaintenanceReminders(
  db: Writer,
  userId: string,
  which: ItemSelection,
  { reading }: { reading: boolean },
) {
  const items = await remindedItems(
    db,
    and(
      eq(schema.maintenanceItem.userId, userId),
      which === "all"
        ? undefined
        : "vehicleId" in which
          ? eq(schema.maintenanceItem.vehicleId, which.vehicleId)
          : inArray(schema.maintenanceItem.id, which.itemIds),
    ),
  );
  if (items.length === 0) return;
  const active = items.filter((item) => !item.archived);

  const [preferences] = await db
    .select({
      timeZone: schema.userPreferences.timeZone,
      dueSoonDays: schema.userPreferences.dueSoonDays,
      dueSoonMiles: schema.userPreferences.dueSoonMiles,
      reminderSendTime: schema.userPreferences.reminderSendTime,
    })
    .from(schema.userPreferences)
    .where(eq(schema.userPreferences.userId, userId));
  const mileages = reading
    ? await latestMileages(db, [...new Set(active.map((item) => item.vehicleId))])
    : new Map<string, number | null>();
  const now = new Date();
  const options = {
    now,
    timeZone: preferences?.timeZone ?? "UTC",
    sendTime: preferences?.reminderSendTime ?? DEFAULT_REMINDER_SEND_TIME,
    window: {
      days: preferences?.dueSoonDays ?? DEFAULT_DUE_SOON_WINDOW.days,
      miles: preferences?.dueSoonMiles ?? DEFAULT_DUE_SOON_WINDOW.miles,
    },
  };
  const sends = active.flatMap((item) =>
    maintenanceReminderSends(item, { ...options, mileage: mileages.get(item.vehicleId) ?? null }).map(
      ({ deliveryKey, sendAt }) => ({ userId, maintenanceItemId: item.id, deliveryKey, sendAt }),
    ),
  );
  const cycles = new Map(
    active.flatMap((item) => {
      const next = nextDue(item);
      return next === undefined ? [] : [[item.id, maintenanceReminderCycle(item.id, next)] as const];
    }),
  );

  const pending = await db
    .select({ id: delivery.id, deliveryKey: delivery.deliveryKey, sendAt: delivery.sendAt, itemId: delivery.maintenanceItemId })
    .from(delivery)
    .where(
      and(
        inArray(
          delivery.maintenanceItemId,
          items.map((item) => item.id),
        ),
        isNull(delivery.sentAt),
      ),
    );
  const keys = new Set(sends.map((send) => send.deliveryKey));
  const dropped = pending.filter((row) => {
    if (keys.has(row.deliveryKey)) return false;
    if (reading) return true;
    const cycle = row.itemId === null ? undefined : cycles.get(row.itemId);
    return !(row.sendAt <= now && cycle !== undefined && row.deliveryKey.startsWith(cycle));
  });
  if (dropped.length > 0) {
    // One a sweep has sent since is kept.
    await db.delete(delivery).where(
      and(
        inArray(
          delivery.id,
          dropped.map((row) => row.id),
        ),
        isNull(delivery.sentAt),
      ),
    );
  }
  if (sends.length > 0) {
    // A pending send moves with its item; one already due stays due for the next sweep, unless a reading says when.
    await db
      .insert(delivery)
      .values(sends)
      .onConflictDoUpdate({
        target: delivery.deliveryKey,
        set: { sendAt: sql`excluded.send_at` },
        setWhere: and(isNull(delivery.sentAt), reading ? undefined : gt(delivery.sendAt, now)),
      });
  }
}
