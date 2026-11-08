-- Hand-edited: a deleted Category nulls only the Due Date's link to it (SET NULL with a column list), not user_id;
-- Drizzle can't declare that. The column is nullable and isn't backfilled: existing Due Dates have no Category.
ALTER TABLE "due_date" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_category_fk" FOREIGN KEY ("category_id","user_id") REFERENCES "public"."category"("id","user_id") ON DELETE SET NULL ("category_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "due_date_category_id_index" ON "due_date" USING btree ("category_id");
