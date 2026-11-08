CREATE TYPE "public"."household_role" AS ENUM('owner', 'partner');--> statement-breakpoint
CREATE TABLE "household" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"baseline_prompt_dismissed" boolean,
	"due_soon_days" integer,
	"due_soon_miles" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "household_member" (
	"user_id" text PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"role" "household_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "household_member" ADD CONSTRAINT "household_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_member" ADD CONSTRAINT "household_member_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_member_household_id_idx" ON "household_member" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "household_member_one_owner_idx" ON "household_member" USING btree ("household_id") WHERE "household_member"."role" = 'owner';--> statement-breakpoint
-- Every existing user becomes the Owner of a new Household of their own, which takes over the Household's settings
-- from their preferences (null, so the defaults apply, for anyone who never saved any).
WITH assigned AS MATERIALIZED (
	SELECT "id" AS "user_id", gen_random_uuid() AS "household_id" FROM "user"
), households AS (
	INSERT INTO "household" ("id", "baseline_prompt_dismissed", "due_soon_days", "due_soon_miles")
	SELECT assigned."household_id", p."baseline_prompt_dismissed", p."due_soon_days", p."due_soon_miles"
	FROM assigned LEFT JOIN "user_preferences" p ON p."user_id" = assigned."user_id"
)
INSERT INTO "household_member" ("user_id", "household_id", "role")
SELECT "user_id", "household_id", 'owner' FROM assigned;--> statement-breakpoint
ALTER TABLE "user_preferences" DROP COLUMN "baseline_prompt_dismissed";--> statement-breakpoint
ALTER TABLE "user_preferences" DROP COLUMN "due_soon_days";--> statement-breakpoint
ALTER TABLE "user_preferences" DROP COLUMN "due_soon_miles";