CREATE TABLE "default_calendar" (
	"user_id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"calendar_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "default_calendar" ADD CONSTRAINT "default_calendar_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "default_calendar" ADD CONSTRAINT "default_calendar_account_id_auth_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."auth_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "default_calendar_account_id_idx" ON "default_calendar" USING btree ("account_id");