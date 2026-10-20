DO $$ 
BEGIN 
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'user_code') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'customer_code') THEN
      ALTER TABLE "users" RENAME COLUMN "customer_code" TO "user_code";
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_customer_code_unique') THEN
        ALTER TABLE "users" RENAME CONSTRAINT "users_customer_code_unique" TO "users_user_code_unique";
      END IF;
    ELSE
      ALTER TABLE "users" ADD COLUMN "user_code" varchar(50);
      ALTER TABLE "users" ADD CONSTRAINT "users_user_code_unique" UNIQUE("user_code");
    END IF;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "position" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "merchandise_weight" varchar(100);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "cooler_id" uuid REFERENCES "coolers"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "inventory_record_id" uuid REFERENCES "inventory"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "packed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "pre_order_information" text;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "status" varchar(50);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "reasons" jsonb;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "evidence_urls" jsonb;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "expiration_date" timestamp;
--> statement-breakpoint
ALTER TABLE "subcategories" ADD COLUMN IF NOT EXISTS "position" integer DEFAULT 0 NOT NULL;
