ALTER TABLE "collection" ADD COLUMN "seq" bigint;
--> statement-breakpoint
-- Number existing rows in the order they were listed until now: oldest first, ties by id.
UPDATE "collection" SET "seq" = ordered.n FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "collection") AS ordered WHERE "collection"."id" = ordered."id";
--> statement-breakpoint
ALTER TABLE "collection" ALTER COLUMN "seq" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "collection" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (sequence name "collection_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);
--> statement-breakpoint
SELECT setval('"collection_seq_seq"', coalesce(max("seq"), 0) + 1, false) FROM "collection";
--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "seq" bigint;
--> statement-breakpoint
-- Number existing rows in the order they were listed until now: oldest first, ties by id.
UPDATE "account" SET "seq" = ordered.n FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "account") AS ordered WHERE "account"."id" = ordered."id";
--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "seq" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (sequence name "account_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);
--> statement-breakpoint
SELECT setval('"account_seq_seq"', coalesce(max("seq"), 0) + 1, false) FROM "account";
--> statement-breakpoint
ALTER TABLE "category" ADD COLUMN "seq" bigint;
--> statement-breakpoint
-- Number existing rows in the order they were listed until now: oldest first, ties by id.
UPDATE "category" SET "seq" = ordered.n FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "category") AS ordered WHERE "category"."id" = ordered."id";
--> statement-breakpoint
ALTER TABLE "category" ALTER COLUMN "seq" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "category" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (sequence name "category_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);
--> statement-breakpoint
SELECT setval('"category_seq_seq"', coalesce(max("seq"), 0) + 1, false) FROM "category";
