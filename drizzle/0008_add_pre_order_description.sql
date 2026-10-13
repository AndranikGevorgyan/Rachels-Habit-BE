ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "pre_order_description" text;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "pre_order_description" text;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "pre_order_description" text;
