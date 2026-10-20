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
