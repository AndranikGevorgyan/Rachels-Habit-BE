ALTER TABLE "inventory" ADD COLUMN "lot_id" varchar(255);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "status" varchar(50);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "reason" varchar(255);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "evidence_url" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "expiration_date" timestamp;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "lot_id" varchar(255);