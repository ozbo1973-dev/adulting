ALTER TABLE "household_member" ADD COLUMN "joined_at" timestamp with time zone;--> statement-breakpoint
-- No one has handed over yet, so each role still says how its person came in: a Partner joined when their row was
-- last moved, and an Owner either started their Household (null) or had it copied for them as they left another.
UPDATE "household_member" m
SET "joined_at" = CASE WHEN m."role" = 'partner' THEN m."created_at" ELSE h."copied_at" END
FROM "household" h
WHERE h."id" = m."household_id";
