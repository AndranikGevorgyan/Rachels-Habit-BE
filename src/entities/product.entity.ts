import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  text,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { items } from './item.entity';

export const PRODUCT_SALE_MODES = [
  'on_sale',
  'off_sale',
  'limit_to_inventory',
  'remove_from_orders',
] as const;
export type ProductSaleMode = (typeof PRODUCT_SALE_MODES)[number];

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: varchar('product_id', { length: 50 }).notNull().unique(), // e.g. PR-001
    itemId: uuid('item_id')
      .references(() => items.id)
      .notNull(),

    merchandisingName: varchar('merchandising_name', { length: 255 }).notNull(),
    description: text('description'),

    // Pricing
    marginSugPrice: integer('margin_sug_price').default(0).notNull(), // calculated or suggested
    sellingPrice: integer('selling_price').default(0).notNull(), // in cents
    finalMargin: varchar('final_margin', { length: 50 }), // e.g. 41.68%

    // Visibility
    isLive: boolean('is_live').default(false).notNull(), // Whether product is visible to customers
    saleMode: varchar('sale_mode', { length: 50 })
      .$type<ProductSaleMode>()
      .default('off_sale')
      .notNull(),
    position: integer('position').default(0).notNull(), // For sorting products in the UI
    isArchived: boolean('is_archived').default(false).notNull(), // Soft delete flag

    // Pre-order fields
    preOrderInformation: text('pre_order_information'),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    itemIdx: index('idx_products_item_id').on(t.itemId),
  }),
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

export interface ProductWithCategories extends Product {
  categories: string[];
}
