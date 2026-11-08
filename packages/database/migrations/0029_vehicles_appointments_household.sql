-- Hand-edited: Drizzle wrote the constraints in an order Postgres refuses (a composite foreign key before its target's
-- unique key). Every record moves to its user's Household; a user with records always has one, as each request makes
-- one. The Appointment links set just the link column to null (SET NULL with a column list), as migration 0014 did.
ALTER TABLE "appointment" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "mileage_reading" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "service_record" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "vehicle" ADD COLUMN "household_id" uuid;--> statement-breakpoint
UPDATE "vehicle" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "vehicle"."user_id";--> statement-breakpoint
UPDATE "mileage_reading" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "mileage_reading"."user_id";--> statement-breakpoint
UPDATE "maintenance_item" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "maintenance_item"."user_id";--> statement-breakpoint
UPDATE "service_record" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "service_record"."user_id";--> statement-breakpoint
UPDATE "service_record_item" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "service_record_item"."user_id";--> statement-breakpoint
UPDATE "appointment" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "appointment"."user_id";--> statement-breakpoint
ALTER TABLE "appointment" DROP CONSTRAINT "appointment_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "appointment" DROP CONSTRAINT "appointment_vehicle_fk";--> statement-breakpoint
ALTER TABLE "appointment" DROP CONSTRAINT "appointment_maintenance_item_fk";--> statement-breakpoint
ALTER TABLE "maintenance_item" DROP CONSTRAINT "maintenance_item_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "maintenance_item" DROP CONSTRAINT "maintenance_item_vehicle_fk";--> statement-breakpoint
ALTER TABLE "mileage_reading" DROP CONSTRAINT "mileage_reading_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "mileage_reading" DROP CONSTRAINT "mileage_reading_vehicle_fk";--> statement-breakpoint
ALTER TABLE "service_record" DROP CONSTRAINT "service_record_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "service_record" DROP CONSTRAINT "service_record_vehicle_fk";--> statement-breakpoint
ALTER TABLE "service_record_item" DROP CONSTRAINT "service_record_item_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "service_record_item" DROP CONSTRAINT "service_record_item_record_fk";--> statement-breakpoint
ALTER TABLE "service_record_item" DROP CONSTRAINT "service_record_item_item_fk";--> statement-breakpoint
ALTER TABLE "vehicle" DROP CONSTRAINT "vehicle_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "maintenance_item" DROP CONSTRAINT "maintenance_item_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "service_record" DROP CONSTRAINT "service_record_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "vehicle" DROP CONSTRAINT "vehicle_id_user_id_unique";--> statement-breakpoint
DROP INDEX "appointment_user_id_starts_at_index";--> statement-breakpoint
ALTER TABLE "appointment" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "maintenance_item" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mileage_reading" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "service_record" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "service_record_item" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicle" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "service_record" ADD CONSTRAINT "service_record_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_vehicle_fk" FOREIGN KEY ("vehicle_id","household_id") REFERENCES "public"."vehicle"("id","household_id") ON DELETE SET NULL ("vehicle_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_maintenance_item_fk" FOREIGN KEY ("maintenance_item_id","household_id") REFERENCES "public"."maintenance_item"("id","household_id") ON DELETE SET NULL ("maintenance_item_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_vehicle_fk" FOREIGN KEY ("vehicle_id","household_id") REFERENCES "public"."vehicle"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mileage_reading" ADD CONSTRAINT "mileage_reading_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mileage_reading" ADD CONSTRAINT "mileage_reading_vehicle_fk" FOREIGN KEY ("vehicle_id","household_id") REFERENCES "public"."vehicle"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record" ADD CONSTRAINT "service_record_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record" ADD CONSTRAINT "service_record_vehicle_fk" FOREIGN KEY ("vehicle_id","household_id") REFERENCES "public"."vehicle"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_record_fk" FOREIGN KEY ("service_record_id","household_id") REFERENCES "public"."service_record"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_item_fk" FOREIGN KEY ("maintenance_item_id","household_id") REFERENCES "public"."maintenance_item"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_household_id_starts_at_index" ON "appointment" USING btree ("household_id","starts_at");--> statement-breakpoint
ALTER TABLE "appointment" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "maintenance_item" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "mileage_reading" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "service_record" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "service_record_item" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "vehicle" DROP COLUMN "user_id";