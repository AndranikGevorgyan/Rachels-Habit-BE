ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "packing_notes" text;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "packed_quantity" double precision;
