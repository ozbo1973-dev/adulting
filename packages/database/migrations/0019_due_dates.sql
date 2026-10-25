-- Hand-edited: a deleted Account nulls only the Due Date's link to it (SET NULL with a column list), not user_id;
-- Drizzle can't declare that. The new columns elsewhere are nullable, so existing rows need nothing: a user's null
-- Due Date emails mean on, and a delivery's null Due Date means it's another source's.
CREATE TYPE "public"."due_date_repeat" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TABLE "due_date" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"date" date NOT NULL,
	"repeat" "due_date_repeat",
	"amount_cents" bigint,
	"account_id" uuid,
	"reminder_days" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "due_date_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "due_date_amount_cents_positive" CHECK ("due_date"."amount_cents" > 0),
	CONSTRAINT "due_date_reminder_days_range" CHECK ("due_date"."reminder_days" between 0 and 90)
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "due_date_reminder_emails" boolean;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD COLUMN "due_date_id" uuid;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_account_fk" FOREIGN KEY ("account_id","user_id") REFERENCES "public"."account"("id","user_id") ON DELETE SET NULL ("account_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "due_date_user_id_index" ON "due_date" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "due_date_account_id_index" ON "due_date" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD CONSTRAINT "reminder_delivery_due_date_id_due_date_id_fk" FOREIGN KEY ("due_date_id") REFERENCES "public"."due_date"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_delivery_due_date_id_index" ON "reminder_delivery" USING btree ("due_date_id");