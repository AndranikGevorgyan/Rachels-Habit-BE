ALTER TABLE "orders" ADD COLUMN "order_code" varchar(50);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_order_code_unique" UNIQUE("order_code");