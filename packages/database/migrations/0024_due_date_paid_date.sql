CREATE TABLE "due_date_paid_date" (
	"due_date_id" uuid NOT NULL,
	"date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "due_date_paid_date_due_date_id_date_pk" PRIMARY KEY("due_date_id","date")
);
--> statement-breakpoint
ALTER TABLE "due_date_paid_date" ADD CONSTRAINT "due_date_paid_date_due_date_id_due_date_id_fk" FOREIGN KEY ("due_date_id") REFERENCES "public"."due_date"("id") ON DELETE cascade ON UPDATE no action;