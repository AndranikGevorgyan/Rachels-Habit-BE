/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  text,
  timestamp,
  primaryKey,
  doublePrecision,
  jsonb,
} from 'drizzle-orm/pg-core';

export const products = pgTable('products', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  type: varchar('type', { length: 100 }).notNull(), // 'meat', 'fish', 'multivitamins' etc.
  description: text('description'),
  distributorPrice: integer('distributor_price').notNull(), // price in cents
  customerPrice: integer('customer_price').notNull(), // price in cents
  cost: integer('cost').default(0).notNull(), // cost in cents for expense calculation
  imageUrl: varchar('image_url', { length: 500 }),
  inventoryType: varchar('inventory_type', { length: 50 })
    .$type<'count' | 'weight'>()
    .default('count')
    .notNull(),
  stock: doublePrecision('stock').default(0).notNull(),
  inStock: boolean('in_stock').default(true).notNull(),

  // New fields from UI
  distributorId: uuid('distributor_id'), // Link to distributor user
  sourceId: uuid('source_id'), // Link to source user
  subCategory: varchar('sub_category', { length: 100 }),
  merchandisingName: varchar('merchandising_name', { length: 255 }),
  images: jsonb('images'), // Array of photo URLs
  buyingUnit: varchar('buying_unit', { length: 100 }), // e.g. Case/Box
  buyingPrice: integer('buying_price'), // in cents
  contents: varchar('contents', { length: 100 }), // e.g. 16
  singleItemUnit: varchar('single_item_unit', { length: 100 }), // e.g. 1 steak (12 oz)
  costPerUnit: integer('cost_per_unit'), // in cents
  marginSugPrice: integer('margin_sug_price'), // in cents
  sellingPrice: integer('selling_price'), // in cents
  finalMargin: varchar('final_margin', { length: 50 }), // e.g. 41.68%
  isLive: boolean('is_live').default(false).notNull(), // Whether product is visible to customers
  position: integer('position').default(0).notNull(), // For sorting products in the UI

  // New calculation fields
  weightPerPieceOz: doublePrecision('weight_per_piece_oz'),
  lbsPerCase: doublePrecision('lbs_per_case'),
  unitsPerCase: integer('units_per_case'),

  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productCategories = pgTable(
  'product_categories',
  {
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: uuid('category_id')
      .references(() => categories.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.productId, t.categoryId] }),
  }),
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

export interface ProductWithCategories extends Product {
  categories: string[];
}

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;

export type ProductCategory = typeof productCategories.$inferSelect;
export type NewProductCategory = typeof productCategories.$inferInsert;
