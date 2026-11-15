ALTER TABLE "user" ADD COLUMN "support_access_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "support_access_used_by" text;