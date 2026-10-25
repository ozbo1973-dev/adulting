-- Both new columns are nullable, so existing rows need nothing: a user's null means Appointment Reminder emails are
-- on, and a delivery's null means no email, as those already sent predate emails (pending ones are set when sent).
CREATE TYPE "public"."reminder_email_status" AS ENUM('pending', 'sent', 'late', 'off', 'withdrawn');--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "appointment_reminder_emails" boolean;--> statement-breakpoint
ALTER TABLE "reminder_delivery" ADD COLUMN "email_status" "reminder_email_status";--> statement-breakpoint
CREATE INDEX "reminder_delivery_email_pending_index" ON "reminder_delivery" USING btree ("send_at") WHERE "reminder_delivery"."email_status" = 'pending';