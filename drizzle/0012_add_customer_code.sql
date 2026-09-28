ALTER TABLE "users" ADD COLUMN "customer_code" varchar(50);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_customer_code_unique" UNIQUE("customer_code");
