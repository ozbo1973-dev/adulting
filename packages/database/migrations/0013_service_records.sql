CREATE TABLE "service_record" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"date" date NOT NULL,
	"mileage" integer NOT NULL,
	"cost_cents" bigint,
	"shop" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "service_record_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_record_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "service_record_mileage_not_negative" CHECK ("service_record"."mileage" >= 0),
	CONSTRAINT "service_record_cost_cents_not_negative" CHECK ("service_record"."cost_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_record_item" (
	"user_id" text NOT NULL,
	"service_record_id" uuid NOT NULL,
	"maintenance_item_id" uuid NOT NULL,
	CONSTRAINT "service_record_item_service_record_id_maintenance_item_id_pk" PRIMARY KEY("service_record_id","maintenance_item_id")
);
--> statement-breakpoint
ALTER TABLE "maintenance_item" ADD CONSTRAINT "maintenance_item_id_user_id_unique" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "service_record" ADD CONSTRAINT "service_record_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record" ADD CONSTRAINT "service_record_vehicle_fk" FOREIGN KEY ("vehicle_id","user_id") REFERENCES "public"."vehicle"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_record_fk" FOREIGN KEY ("service_record_id","user_id") REFERENCES "public"."service_record"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_record_item" ADD CONSTRAINT "service_record_item_item_fk" FOREIGN KEY ("maintenance_item_id","user_id") REFERENCES "public"."maintenance_item"("id","user_id") ON DELETE cascade ON UPDATE no action;