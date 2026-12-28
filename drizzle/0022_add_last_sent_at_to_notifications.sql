ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "last_sent_at" timestamp;
--> statement-breakpoint
ALTER TABLE "scheduled_notifications" ADD COLUMN IF NOT EXISTS "last_sent_at" timestamp;
