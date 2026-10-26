CREATE TABLE "calendar_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"appointment_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"calendar_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"provider_event_id" text,
	"wanted" boolean NOT NULL,
	"op" text NOT NULL,
	"state" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_account_id_auth_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."auth_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_event_appointment_calendar_idx" ON "calendar_event" USING btree ("appointment_id","account_id","calendar_id");--> statement-breakpoint
CREATE INDEX "calendar_event_user_id_idx" ON "calendar_event" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "calendar_event_account_id_idx" ON "calendar_event" USING btree ("account_id");