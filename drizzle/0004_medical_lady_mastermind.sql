ALTER TABLE "users" ADD COLUMN "packer_code" varchar(50);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_packer_code_unique" UNIQUE("packer_code");