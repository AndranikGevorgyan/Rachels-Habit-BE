ALTER TABLE "products" ADD COLUMN "distributor_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sub_category" varchar(100);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "merchandising_name" varchar(255);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "images" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "buying_unit" varchar(100);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "buying_price" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "contents" varchar(100);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "single_item_unit" varchar(100);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "cost_per_unit" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "margin_sug_price" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "selling_price" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "final_margin" varchar(50);