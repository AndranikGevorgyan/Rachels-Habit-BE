CREATE INDEX IF NOT EXISTS "idx_users_role_id" ON "users" ("role_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_distributor_id" ON "users" ("distributor_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_product_categories_product_id" ON "product_categories" ("product_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_product_categories_category_id" ON "product_categories" ("category_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_products_distributor_id" ON "products" ("distributor_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_products_source_id" ON "products" ("source_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_order_items_order_id" ON "order_items" ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_order_items_product_id" ON "order_items" ("product_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_order_users_order_id" ON "order_users" ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_order_users_user_id" ON "order_users" ("user_id");