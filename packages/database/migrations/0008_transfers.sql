CREATE TABLE "transfer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"from_account_id" uuid NOT NULL,
	"to_account_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "transfer_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_amount_cents_positive" CHECK ("transfer"."amount_cents" > 0),
	CONSTRAINT "transfer_between_two_accounts" CHECK ("transfer"."from_account_id" <> "transfer"."to_account_id")
);
--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_from_account_fk" FOREIGN KEY ("from_account_id","user_id") REFERENCES "public"."account"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_to_account_fk" FOREIGN KEY ("to_account_id","user_id") REFERENCES "public"."account"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transfer_user_id_date_idx" ON "transfer" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "transfer_from_account_id_idx" ON "transfer" USING btree ("from_account_id");--> statement-breakpoint
CREATE INDEX "transfer_to_account_id_idx" ON "transfer" USING btree ("to_account_id");