ALTER TABLE "roles" ADD COLUMN "role_code" varchar(50);--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_role_code_unique" UNIQUE("role_code");