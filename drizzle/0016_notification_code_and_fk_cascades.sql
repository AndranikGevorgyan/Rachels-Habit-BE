ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "notification_code" varchar(50) UNIQUE;
--> statement-breakpoint
ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_distributor_id_distributors_id_fk";
--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_source_id_sources_id_fk";
--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE SET NULL;
