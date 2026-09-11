ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'requested';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "quickbooks_invoice_id" varchar(255);