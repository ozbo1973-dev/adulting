-- Hand-edited: a deleted Vehicle or Maintenance Item nulls only the Appointment's link to it (SET NULL with a column
-- list), not user_id; Drizzle can't declare that.
CREATE TABLE "appointment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"date" date NOT NULL,
	"time" time NOT NULL,
	"time_zone" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"location" text,
	"notes" text,
	"vehicle_id" uuid,
	"maintenance_item_id" uuid,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "appointment_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_item_has_vehicle" CHECK ("appointment"."maintenance_item_id" is null or "appointment"."vehicle_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_vehicle_fk" FOREIGN KEY ("vehicle_id","user_id") REFERENCES "public"."vehicle"("id","user_id") ON DELETE SET NULL ("vehicle_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_maintenance_item_fk" FOREIGN KEY ("maintenance_item_id","user_id") REFERENCES "public"."maintenance_item"("id","user_id") ON DELETE SET NULL ("maintenance_item_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_user_id_starts_at_index" ON "appointment" USING btree ("user_id","starts_at");