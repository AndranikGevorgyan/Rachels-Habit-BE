ALTER TABLE "orders" DROP CONSTRAINT "orders_customer_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_assigned_staff_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_distributor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN IF EXISTS "customer_id";--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN IF EXISTS "assigned_staff_id";--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN IF EXISTS "distributor_id";