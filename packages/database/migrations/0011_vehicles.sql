CREATE TABLE "mileage_reading" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"date" date NOT NULL,
	"mileage" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mileage_reading_vehicle_id_date_unique" UNIQUE("vehicle_id","date"),
	CONSTRAINT "mileage_reading_mileage_not_negative" CHECK ("mileage_reading"."mileage" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vehicle" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"year" integer,
	"make" text,
	"model" text,
	"vin" text,
	"license_plate" text,
	"purchase_date" date,
	"purchase_price_cents" bigint,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "vehicle_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "vehicle_purchase_price_cents_not_negative" CHECK ("vehicle"."purchase_price_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "mileage_reading" ADD CONSTRAINT "mileage_reading_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mileage_reading" ADD CONSTRAINT "mileage_reading_vehicle_fk" FOREIGN KEY ("vehicle_id","user_id") REFERENCES "public"."vehicle"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;