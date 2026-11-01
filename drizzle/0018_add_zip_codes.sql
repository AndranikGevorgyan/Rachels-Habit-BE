CREATE TABLE IF NOT EXISTS "zip_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "zip_code" varchar(20) NOT NULL UNIQUE,
  "city" varchar(100),
  "state" varchar(100),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

