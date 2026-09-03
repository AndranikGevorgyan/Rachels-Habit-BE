CREATE TABLE IF NOT EXISTS "notification_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(255) NOT NULL,
	"subtext" text NOT NULL,
	"action" varchar(255) NOT NULL,
	"http_method" varchar(10) NOT NULL,
	"schedule_delay" integer NOT NULL,
	"schedule_unit" varchar(20) DEFAULT 'minutes' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
