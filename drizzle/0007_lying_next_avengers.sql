ALTER TABLE "users" ADD COLUMN "company_name" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payment_terms" varchar(50);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "delivery_schedule" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "contacts" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "documents" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notes" text;