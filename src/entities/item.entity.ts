import {
  pgTable,
  uuid,
  varchar,
  integer,
  jsonb,
  text,
  timestamp,
  index,
  boolean,
} from 'drizzle-orm/pg-core';
import { distributors, Distributor } from './distributor.entity';
import { sources, Source } from './source.entity';
import { categories, Category } from './category.entity';
import { subcategories, Subcategory } from './subcategory.entity';

export const items = pgTable(
  'items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    itemCode: varchar('item_code', { length: 50 }).notNull().unique(), // e.g. IT-000001
    name: varchar('name', { length: 255 }).notNull(),
    merchandisingName: varchar('merchandising_name', { length: 255 }),
    merchandiseWeight: varchar('merchandise_weight', { length: 100 }),
    description: text('description'),
    preOrderInformation: text('pre_order_information'),
    categoryId: uuid('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    subcategoryId: uuid('subcategory_id').references(() => subcategories.id, {
      onDelete: 'set null',
    }),

    // Media
    photos: jsonb('photos').$type<ItemPhoto[]>(), // Array of up to 3 photos with isPrimary flag

    // Pricing & Purchase Info
    buyingUnit: varchar('buying_unit', { length: 100 }), // e.g. Case/Box
    buyingPrice: integer('buying_price').default(0).notNull(), // in cents
    contents: integer('contents').default(1).notNull(), // e.g. 16
    singleItemUnit: varchar('single_item_unit', { length: 100 }), // e.g. 1 steak (12 oz)
    costPerUnit: integer('cost_per_unit').default(0).notNull(), // calculated

    // Relationships
    distributorId: uuid('distributor_id').references(() => distributors.id, {
      onDelete: 'set null',
    }),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }), // optional or required based on business logic

    // Soft Delete
    isArchived: boolean('is_archived').default(false).notNull(),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    distributorIdx: index('idx_items_distributor_id').on(t.distributorId),
    sourceIdx: index('idx_items_source_id').on(t.sourceId),
    categoryIdx: index('idx_items_category_id').on(t.categoryId),
    subcategoryIdx: index('idx_items_subcategory_id').on(t.subcategoryId),
  }),
);

export interface ItemPhoto {
  url: string;
  isPrimary: boolean;
}

export type Item = typeof items.$inferSelect & {
  category?: Category | null;
  subcategory?: Subcategory | null;
  distributor?: Distributor | null;
  source?: Source | null;
  totalCaseWeight?: string | null;
  total_case_weight?: string | null;
};
export type NewItem = typeof items.$inferInsert;
