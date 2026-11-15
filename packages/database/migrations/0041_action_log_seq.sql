DROP INDEX "administrator_action_at_idx";--> statement-breakpoint
ALTER TABLE "administrator_action" ADD COLUMN "seq" bigint;
--> statement-breakpoint
-- Number existing entries in the order they were made: oldest first, by when; entries made in the same instant had
-- no order, so their ids break the tie.
UPDATE "administrator_action" SET "seq" = ordered.n FROM (SELECT "id", row_number() OVER (ORDER BY "at", "id") AS n FROM "administrator_action") AS ordered WHERE "administrator_action"."id" = ordered."id";
--> statement-breakpoint
ALTER TABLE "administrator_action" ALTER COLUMN "seq" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "administrator_action" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (sequence name "administrator_action_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);
--> statement-breakpoint
SELECT setval('"administrator_action_seq_seq"', coalesce(max("seq"), 0) + 1, false) FROM "administrator_action";
--> statement-breakpoint
CREATE INDEX "administrator_action_seq_idx" ON "administrator_action" USING btree ("seq");
