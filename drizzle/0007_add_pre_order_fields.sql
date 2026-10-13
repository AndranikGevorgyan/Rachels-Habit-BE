ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "is_pre_order" boolean DEFAULT false NOT NULL;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "pre_order_release_date" timestamp;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "pre_order_limit" integer;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "is_pre_order" boolean DEFAULT false NOT NULL;
