ALTER TABLE "users" ADD COLUMN "stripe_customer_id" varchar(255);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_items_subcategory_id" ON "items" ("subcategory_id");