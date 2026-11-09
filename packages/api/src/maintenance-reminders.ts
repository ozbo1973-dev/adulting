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
import { and, eq, gt, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { householdOf } from "./households";
import { maintenanceStatusOf } from "./maintenance-status";
import { latestMileages } from "./mileages";
import { dueAfterFor, dueBeforeTheyJoined, reminderRecipients, recipientKey } from "./reminder-recipients";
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
  const active = items.filter((item) => !item.archived);

  const recipients = await reminderRecipients(db, householdId);
  const members = new Set(recipients.map((recipient) => recipient.userId));
  const mileages = reading
    ? await latestMileages(db, [...new Set(active.map((item) => item.vehicleId))])
    : new Map<string, number | null>();
  const now = new Date();
  const existing = await db
    .select({
      id: delivery.id,
      userId: delivery.userId,
      deliveryKey: delivery.deliveryKey,
      sendAt: delivery.sendAt,
      sentAt: delivery.sentAt,
      itemId: delivery.maintenanceItemId,
    })
    .from(delivery)
    .where(
      inArray(
        delivery.maintenanceItemId,
        items.map((item) => item.id),
      ),
    );
  const sends = recipients.flatMap((recipient) => {
    const { userId, preferences } = recipient;
    const options = {
      now,
      timeZone: preferences.timeZone,
      sendTime: preferences.reminderSendTime,
      window: { days: preferences.dueSoonDays, miles: preferences.dueSoonMiles },
    };
    const passedOver = dueBeforeTheyJoined(recipient, existing);
    return active.flatMap((item) =>
      maintenanceReminderSends(item, {
        ...options,
        mileage: mileages.get(item.vehicleId) ?? null,
        dueAfter: dueAfterFor(recipient, item),
      })
        .filter(({ deliveryKey }) => !passedOver.has(deliveryKey))
        .map(({ deliveryKey, sendAt }) => ({ userId, householdId, maintenanceItemId: item.id, deliveryKey, sendAt })),
    );
  });
  const cycles = new Map(
    active.flatMap((item) => {
      const next = nextDue(item);
      return next === undefined ? [] : [[item.id, maintenanceReminderCycle(item.id, next)] as const];
    }),
  );

  const keys = new Set(sends.map((send) => recipientKey(send.userId, send.deliveryKey)));
  const dropped = existing.filter((row) => {
    if (row.sentAt !== null || keys.has(recipientKey(row.userId, row.deliveryKey))) return false;
    if (reading || !members.has(row.userId)) return true;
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
        target: [delivery.deliveryKey, delivery.userId],
        set: { sendAt: sql`excluded.send_at` },
        setWhere: and(isNull(delivery.sentAt), reading ? undefined : gt(delivery.sendAt, now)),
      });
  }
}
