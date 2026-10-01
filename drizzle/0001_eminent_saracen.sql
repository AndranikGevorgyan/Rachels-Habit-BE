ALTER TABLE "orders" ADD COLUMN "on_route_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivered_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cooler_pickup_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "returned_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancelled_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "archived_at" timestamp;