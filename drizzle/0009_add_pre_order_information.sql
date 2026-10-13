ALTER TABLE "items" DROP COLUMN IF EXISTS "pre_order_description";
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "pre_order_information" text;

ALTER TABLE "products" DROP COLUMN IF EXISTS "pre_order_description";
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "pre_order_information" text;

ALTER TABLE "order_items" DROP COLUMN IF EXISTS "pre_order_description";
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "pre_order_information" text;
