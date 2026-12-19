ALTER TABLE "baseline" DROP CONSTRAINT "baseline_household_id_unique";--> statement-breakpoint
ALTER TABLE "baseline" ADD COLUMN "year" text;
--> statement-breakpoint
-- Every Baseline is a full calendar year: one that started after January becomes its whole year, figures and
-- Dec 31 snapshots kept. A gap before the first Budget Month stays as it is.
UPDATE "baseline" SET "year" = left("start_month", 4);
--> statement-breakpoint
ALTER TABLE "baseline" ALTER COLUMN "year" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_household_id_year_unique" UNIQUE("household_id","year");--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_year_format" CHECK ("baseline"."year" ~ '^[0-9]{4}$');
