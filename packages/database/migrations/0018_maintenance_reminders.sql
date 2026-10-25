-- The new columns are nullable, so existing rows need nothing: a user's null send time means 08:00 and their null
-- Maintenance Item emails mean on, and a delivery's null item means it's an Appointment's.
ALTER TABLE "user_preferences" ADD COLUMN "reminder_send_time" text;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "maintenance_reminder_emails" boolean;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD COLUMN "maintenance_item_id" uuid;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_maintenance_item_id_maintenance_item_id_fk" FOREIGN KEY ("maintenance_item_id") REFERENCES "public"."maintenance_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_delivery_maintenance_item_id_index" ON "reminder_delivery" USING btree ("maintenance_item_id");--> statement-breakpoint
-- Hand-added: the date-based sends that Maintenance Items added before Reminders would have had worked out on save,
-- for each on a Vehicle that isn't archived. The due point is nextDue's (packages/shared/src/maintenance.ts), and the
-- key and times are maintenanceReminderSends' (packages/shared/src/maintenance-reminders.ts): the item, its due date
-- and mileage ("-" for none) and the kind; Due Soon at 08:00 in the user's time zone (UTC until they save one) the
-- due-soon days (30 until set) before, Overdue at 08:00 the day after. A send already due counts as sent, with no
-- Reminder, so an item already Due Soon or Overdue by date isn't reminded of what it became before Reminders existed.
-- Mileage-based sends wait on the next reading, as they would have: an item already past its due mileage is reminded
-- of it then.
WITH "next_due" AS (
	SELECT
		"maintenance_item"."id",
		"maintenance_item"."user_id",
		CASE "maintenance_item"."repeat"
			WHEN 'fixed_date' THEN "maintenance_item"."due_date"
			WHEN 'one_time' THEN CASE WHEN "maintenance_item"."last_done_date" IS NULL THEN "maintenance_item"."due_date" END
			-- Postgres adds months as addMonthsToDate does, on the month's last day when it's shorter.
			ELSE coalesce("maintenance_item"."due_date", ("maintenance_item"."last_done_date" + make_interval(months => "maintenance_item"."interval_months"))::date)
		END AS "date",
		CASE "maintenance_item"."repeat"
			WHEN 'fixed_date' THEN NULL
			WHEN 'one_time' THEN CASE WHEN "maintenance_item"."last_done_date" IS NULL THEN "maintenance_item"."due_mileage" END
			ELSE coalesce("maintenance_item"."due_mileage", "maintenance_item"."last_done_mileage" + "maintenance_item"."interval_miles")
		END AS "mileage",
		coalesce("user_preferences"."time_zone", 'UTC') AS "time_zone",
		coalesce("user_preferences"."due_soon_days", 30) AS "due_soon_days"
	FROM "maintenance_item"
	INNER JOIN "vehicle" ON "vehicle"."id" = "maintenance_item"."vehicle_id"
	LEFT JOIN "user_preferences" ON "user_preferences"."user_id" = "maintenance_item"."user_id"
	WHERE "vehicle"."archived_at" IS NULL
), "sends" AS (
	SELECT
		"next_due"."id",
		"next_due"."user_id",
		'maintenance:' || "next_due"."id" || ':' || to_char("next_due"."date", 'YYYY-MM-DD') || ':' || coalesce("next_due"."mileage"::text, '-') || ':' || "kind"."name" AS "delivery_key",
		(("next_due"."date" + "kind"."days") + time '08:00') AT TIME ZONE "next_due"."time_zone" AS "send_at"
	FROM "next_due"
	CROSS JOIN LATERAL (VALUES ('due_soon', -"next_due"."due_soon_days"), ('overdue', 1)) AS "kind"("name", "days")
	WHERE "next_due"."date" IS NOT NULL
)
INSERT INTO "reminder_delivery" ("user_id", "delivery_key", "maintenance_item_id", "send_at", "sent_at")
SELECT "user_id", "delivery_key", "id", "send_at", CASE WHEN "send_at" <= now() THEN now() END
FROM "sends";
