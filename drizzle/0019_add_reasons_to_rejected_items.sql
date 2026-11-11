ALTER TABLE "rejected_items" ADD COLUMN IF NOT EXISTS "reasons" jsonb;
ALTER TABLE "rejected_items" ADD COLUMN IF NOT EXISTS "evidence_urls" jsonb;
ALTER TABLE "rejected_items" ALTER COLUMN "reason" DROP NOT NULL;
