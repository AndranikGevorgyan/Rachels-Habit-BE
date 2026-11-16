ALTER TABLE "rejected_items" ADD COLUMN IF NOT EXISTS "reasons" jsonb;
ALTER TABLE "rejected_items" ADD COLUMN IF NOT EXISTS "evidence_urls" jsonb;
DO $$ 
BEGIN 
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'rejected_items' AND column_name = 'reason'
  ) THEN
    ALTER TABLE "rejected_items" ALTER COLUMN "reason" DROP NOT NULL;
  END IF;
END $$;
