ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "trigger" varchar(255);
ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "timing" varchar(20) DEFAULT 'after' NOT NULL;
ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "icon_url" varchar(500);
ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "target_status" varchar(50);
ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "category" varchar(50) DEFAULT 'orderUpdates';
ALTER TABLE "user_notifications" ADD COLUMN IF NOT EXISTS "icon_url" varchar(500);
ALTER TABLE "user_notifications" ADD COLUMN IF NOT EXISTS "category" varchar(50) DEFAULT 'orderUpdates';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notification_preferences" jsonb DEFAULT '{"orderUpdates":true,"deliveryReminders":true,"subscriptionAlerts":true,"promotions":true,"pushEnabled":true}'::jsonb;

