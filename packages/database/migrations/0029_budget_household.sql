-- Hand-assembled from Drizzle Kit's draft: moves the Budget and everything under it from its user to their Household.
-- The columns are added nullable, backfilled, then set NOT NULL; composite foreign keys drop before the unique keys
-- they rest on, and their replacements are added after the new ones. Both due_date links keep SET NULL with a column
-- list, as in 0019 and 0026, which Drizzle can't declare: a deleted Account or Category nulls only the link.
-- A user who somehow has no Household yet gets one first, as 0028 gave everyone, so none of their records is lost.
WITH assigned AS MATERIALIZED (
	SELECT u."id" AS "user_id", gen_random_uuid() AS "household_id" FROM "user" u
	WHERE NOT EXISTS (SELECT 1 FROM "household_member" m WHERE m."user_id" = u."id")
), households AS (
	INSERT INTO "household" ("id") SELECT "household_id" FROM assigned
)
INSERT INTO "household_member" ("user_id", "household_id", "role")
SELECT "user_id", "household_id", 'owner' FROM assigned;--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "baseline" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "budget" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_month" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_month_category" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "category" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "collection" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "due_date" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "transaction" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "transfer" ADD COLUMN "household_id" uuid;--> statement-breakpoint
UPDATE "account" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "account"."user_id";--> statement-breakpoint
UPDATE "balance_snapshot" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "balance_snapshot"."user_id";--> statement-breakpoint
UPDATE "baseline" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "baseline"."user_id";--> statement-breakpoint
UPDATE "budget" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "budget"."user_id";--> statement-breakpoint
UPDATE "budget_month" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "budget_month"."user_id";--> statement-breakpoint
UPDATE "budget_month_category" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "budget_month_category"."user_id";--> statement-breakpoint
UPDATE "category" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "category"."user_id";--> statement-breakpoint
UPDATE "collection" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "collection"."user_id";--> statement-breakpoint
UPDATE "due_date" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "due_date"."user_id";--> statement-breakpoint
UPDATE "transaction" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "transaction"."user_id";--> statement-breakpoint
UPDATE "transfer" SET "household_id" = m."household_id" FROM "household_member" m WHERE m."user_id" = "transfer"."user_id";--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "baseline" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_month" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_month_category" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "category" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "collection" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "due_date" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "transaction" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "transfer" ALTER COLUMN "household_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account" DROP CONSTRAINT "account_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "account" DROP CONSTRAINT "account_collection_fk";--> statement-breakpoint
ALTER TABLE "balance_snapshot" DROP CONSTRAINT "balance_snapshot_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "balance_snapshot" DROP CONSTRAINT "balance_snapshot_baseline_fk";--> statement-breakpoint
ALTER TABLE "balance_snapshot" DROP CONSTRAINT "balance_snapshot_account_fk";--> statement-breakpoint
ALTER TABLE "baseline" DROP CONSTRAINT "baseline_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "budget" DROP CONSTRAINT "budget_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "budget_month" DROP CONSTRAINT "budget_month_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "budget_month_category" DROP CONSTRAINT "budget_month_category_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "budget_month_category" DROP CONSTRAINT "budget_month_category_month_fk";--> statement-breakpoint
ALTER TABLE "budget_month_category" DROP CONSTRAINT "budget_month_category_category_fk";--> statement-breakpoint
ALTER TABLE "category" DROP CONSTRAINT "category_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "collection" DROP CONSTRAINT "collection_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "due_date" DROP CONSTRAINT "due_date_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "due_date" DROP CONSTRAINT "due_date_account_fk";--> statement-breakpoint
ALTER TABLE "due_date" DROP CONSTRAINT "due_date_category_fk";--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_account_fk";--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_category_fk";--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_liability_account_fk";--> statement-breakpoint
ALTER TABLE "transfer" DROP CONSTRAINT "transfer_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "transfer" DROP CONSTRAINT "transfer_from_account_fk";--> statement-breakpoint
ALTER TABLE "transfer" DROP CONSTRAINT "transfer_to_account_fk";--> statement-breakpoint
ALTER TABLE "account" DROP CONSTRAINT "account_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "baseline" DROP CONSTRAINT "baseline_user_id_unique";--> statement-breakpoint
ALTER TABLE "baseline" DROP CONSTRAINT "baseline_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "budget" DROP CONSTRAINT "budget_user_id_unique";--> statement-breakpoint
ALTER TABLE "budget_month" DROP CONSTRAINT "budget_month_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "category" DROP CONSTRAINT "category_id_user_id_unique";--> statement-breakpoint
ALTER TABLE "collection" DROP CONSTRAINT "collection_id_user_id_unique";--> statement-breakpoint
DROP INDEX "due_date_user_id_index";--> statement-breakpoint
DROP INDEX "transaction_user_id_date_idx";--> statement-breakpoint
DROP INDEX "transfer_user_id_date_idx";--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_household_id_unique" UNIQUE("household_id");--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "budget" ADD CONSTRAINT "budget_household_id_unique" UNIQUE("household_id");--> statement-breakpoint
ALTER TABLE "budget_month" ADD CONSTRAINT "budget_month_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "collection" ADD CONSTRAINT "collection_id_household_id_unique" UNIQUE("id","household_id");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_collection_fk" FOREIGN KEY ("collection_id","household_id") REFERENCES "public"."collection"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_baseline_fk" FOREIGN KEY ("baseline_id","household_id") REFERENCES "public"."baseline"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget" ADD CONSTRAINT "budget_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_month" ADD CONSTRAINT "budget_month_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_month_category" ADD CONSTRAINT "budget_month_category_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_month_category" ADD CONSTRAINT "budget_month_category_month_fk" FOREIGN KEY ("budget_month_id","household_id") REFERENCES "public"."budget_month"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_month_category" ADD CONSTRAINT "budget_month_category_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."category"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection" ADD CONSTRAINT "collection_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE SET NULL ("account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."category"("id","household_id") ON DELETE SET NULL ("category_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."category"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_liability_account_fk" FOREIGN KEY ("liability_account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_from_account_fk" FOREIGN KEY ("from_account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer" ADD CONSTRAINT "transfer_to_account_fk" FOREIGN KEY ("to_account_id","household_id") REFERENCES "public"."account"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "due_date_household_id_index" ON "due_date" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "transaction_household_id_date_idx" ON "transaction" USING btree ("household_id","date");--> statement-breakpoint
CREATE INDEX "transfer_household_id_date_idx" ON "transfer" USING btree ("household_id","date");--> statement-breakpoint
ALTER TABLE "account" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "balance_snapshot" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "baseline" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "budget" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "budget_month" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "budget_month_category" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "category" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "collection" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "due_date" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "transaction" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "transfer" DROP COLUMN "user_id";
