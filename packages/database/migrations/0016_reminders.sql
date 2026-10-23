CREATE TABLE "reminder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"delivery_key" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "reminder_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "reminder_delivery_key_unique" UNIQUE("delivery_key")
);
--> statement-breakpoint
CREATE TABLE "reminder_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"delivery_key" text NOT NULL,
	"appointment_id" uuid,
	"send_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminder_delivery_delivery_key_unique" UNIQUE("delivery_key")
);
--> statement-breakpoint
-- Hand-edited: Appointments added before Reminders get the default ones, 1 day and 2 hours before (no one could
-- choose others yet). The default is dropped after, so the API always says which.
ALTER TABLE "appointment" ADD COLUMN "reminder_minutes" integer[] DEFAULT '{1440,120}' NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ALTER COLUMN "reminder_minutes" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "appointment_reminder_minutes" integer[];--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_appointment_id_appointment_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_user_id_seq_index" ON "reminder" USING btree ("user_id","seq");--> statement-breakpoint
CREATE INDEX "reminder_unread_index" ON "reminder" USING btree ("user_id") WHERE "reminder"."read_at" is null;--> statement-breakpoint
CREATE INDEX "reminder_delivery_pending_index" ON "reminder_delivery" USING btree ("send_at") WHERE "reminder_delivery"."sent_at" is null;--> statement-breakpoint
CREATE INDEX "reminder_delivery_appointment_id_index" ON "reminder_delivery" USING btree ("appointment_id");--> statement-breakpoint
-- Hand-added: the sends those Appointments would have had worked out on save, for each one that's neither cancelled
-- nor done and still to be sent. The key is appointmentReminderSends' (packages/shared/src/appointment-reminders.ts):
-- the Appointment, its start in epoch milliseconds, and the offset.
INSERT INTO "reminder_delivery" ("user_id", "delivery_key", "appointment_id", "send_at")
SELECT
	"appointment"."user_id",
	'appointment:' || "appointment"."id" || ':' || (extract(epoch from "appointment"."starts_at") * 1000)::bigint || ':' || "minutes",
	"appointment"."id",
	"appointment"."starts_at" - make_interval(mins => "minutes")
FROM "appointment" CROSS JOIN unnest("appointment"."reminder_minutes") AS "minutes"
WHERE "appointment"."cancelled_at" IS NULL
	AND "appointment"."done_at" IS NULL
	AND "appointment"."starts_at" - make_interval(mins => "minutes") > now();
