CREATE TYPE "public"."maintenance_repeat" AS ENUM('from_completion', 'fixed_date', 'one_time');--> statement-breakpoint
CREATE TABLE "maintenance_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"name" text NOT NULL,
	"repeat" "maintenance_repeat" NOT NULL,
	"interval_months" integer,
	"interval_miles" integer,
	"last_done_date" date,
	"last_done_mileage" integer,
	"due_date" date,
	"due_mileage" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "maintenance_item_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_item_interval_months_positive" CHECK ("maintenance_item"."interval_months" > 0),
	CONSTRAINT "maintenance_item_interval_miles_positive" CHECK ("maintenance_item"."interval_miles" > 0),
	CONSTRAINT "maintenance_item_last_done_mileage_not_negative" CHECK ("maintenance_item"."last_done_mileage" >= 0),
	CONSTRAINT "maintenance_item_due_mileage_not_negative" CHECK ("maintenance_item"."due_mileage" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "due_soon_days" integer;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "due_soon_miles" integer;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_vehicle_fk" FOREIGN KEY ("vehicle_id","user_id") REFERENCES "public"."vehicle"("id","user_id") ON DELETE cascade ON UPDATE no action;