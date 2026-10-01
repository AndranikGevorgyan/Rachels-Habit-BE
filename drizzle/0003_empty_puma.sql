ALTER TABLE "inventory" DROP COLUMN IF EXISTS "lot_id";--> statement-breakpoint
ALTER TABLE "order_items" DROP COLUMN IF EXISTS "lot_id";