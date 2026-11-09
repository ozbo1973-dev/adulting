-- Hand-edited from Drizzle Kit's draft: a Reminder and its delivery become one per person, each tied to its Household.
-- The columns are added nullable, backfilled, then set NOT NULL. Until now every record had one person in it, so each
-- existing send and Reminder belongs to the Household of the user it's for. An Appointment's existing Reminder lead
-- times are those of its Household's Owner, who chose them. A user who somehow has no Household yet gets one first, as
-- 0029 did, so none of their Reminders is lost.
WITH assigned AS MATERIALIZED (
	SELECT u."id" AS "user_id", gen_random_uuid() AS "household_id" FROM "user" u
	WHERE NOT EXISTS (SELECT 1 FROM "household_member" m WHERE m."user_id" = u."id")
), households AS (
	INSERT INTO "household" ("id") SELECT "household_id" FROM assigned
)
INSERT INTO "household_member" ("user_id", "household_id", "role")
SELECT "user_id", "household_id", 'owner' FROM assigned;--> statement-breakpoint
ALTER TABLE "reminder" DROP CONSTRAINT "reminder_delivery_key_unique";--> statement-breakpoint
ALTER TABLE "reminder_delivery" DROP CONSTRAINT "reminder_delivery_delivery_key_unique";--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "reminders_set_by" text;--> statement-breakpoint
ALTER TABLE "reminder" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD COLUMN "household_id" uuid;--> statement-breakpoint
UPDATE "appointment" SET "reminders_set_by" = m."user_id" FROM "household_member" m WHERE m."household_id" = "appointment"."household_id" AND m."role" = 'owner';--> statement-breakpoint
UPDATE "reminder" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "reminder"."user_id";--> statement-breakpoint
UPDATE "reminder_delivery" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "reminder_delivery"."user_id";--> statement-breakpoint
ALTER TABLE "reminder" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_reminders_set_by_user_id_fk" FOREIGN KEY ("reminders_set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_household_id_index" ON "reminder" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "reminder_delivery_household_id_index" ON "reminder_delivery" USING btree ("household_id");--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_delivery_key_user_id_unique" UNIQUE("delivery_key","user_id");--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_delivery_key_user_id_unique" UNIQUE("delivery_key","user_id");
