ALTER TABLE "items" ALTER COLUMN "category_id" DROP NOT NULL;

ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_category_id_categories_id_fk";
ALTER TABLE "items" ADD CONSTRAINT "items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL;

ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_subcategory_id_subcategories_id_fk";
ALTER TABLE "items" ADD CONSTRAINT "items_subcategory_id_subcategories_id_fk" FOREIGN KEY ("subcategory_id") REFERENCES "subcategories"("id") ON DELETE SET NULL;

ALTER TABLE "subcategories" DROP CONSTRAINT IF EXISTS "subcategories_category_id_categories_id_fk";
ALTER TABLE "subcategories" ADD CONSTRAINT "subcategories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE;
