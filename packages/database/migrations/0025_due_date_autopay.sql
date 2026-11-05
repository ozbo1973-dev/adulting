ALTER TABLE "due_date" ADD COLUMN "autopay" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "due_date" ADD COLUMN "tracked_since" date;--> statement-breakpoint
-- Existing Due Dates are tracked from the day this runs, in each user's time zone (UTC until they choose one), so
-- none of their past dates is Overdue.
UPDATE "due_date" SET "tracked_since" = (now() AT TIME ZONE coalesce(
	(SELECT "time_zone" FROM "user_preferences" WHERE "user_preferences"."user_id" = "due_date"."user_id"),
	'UTC'
))::date;--> statement-breakpoint
ALTER TABLE "due_date" ALTER COLUMN "tracked_since" SET NOT NULL;
