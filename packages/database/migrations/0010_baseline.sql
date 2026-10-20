CREATE TABLE "baseline" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"budget_id" uuid NOT NULL,
	"start_month" text NOT NULL,
	"income_cents" bigint NOT NULL,
	"expense_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "baseline_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "baseline_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "baseline_start_month_format" CHECK ("baseline"."start_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "baseline_income_cents_not_negative" CHECK ("baseline"."income_cents" >= 0),
	CONSTRAINT "baseline_expense_cents_not_negative" CHECK ("baseline"."expense_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD COLUMN "baseline_id" uuid;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_budget_id_budget_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."budget"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_baseline_fk" FOREIGN KEY ("baseline_id","user_id") REFERENCES "public"."baseline"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "balance_snapshot_baseline_id_idx" ON "balance_snapshot" USING btree ("baseline_id");