ALTER TABLE "products" ALTER COLUMN "buying_price" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "buying_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "cost_per_unit" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "cost_per_unit" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "margin_sug_price" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "margin_sug_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "selling_price" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "selling_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN IF EXISTS "distributor_price";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN IF EXISTS "customer_price";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN IF EXISTS "cost";