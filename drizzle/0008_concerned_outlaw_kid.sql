ALTER TABLE "users" ADD COLUMN "logo_url" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "distributor_id" uuid;