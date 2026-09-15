import { pgTable, uuid, integer, varchar, timestamp, index } from 'drizzle-orm/pg-core';
import { items } from './item.entity';
import { orders } from './order.entity';

export const inventory = pgTable(
  'inventory',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    itemId: uuid('item_id')
      .references(() => items.id)
      .notNull(),
    distributorOrderId: uuid('distributor_order_id').references(() => orders.id), // The order from which this was received

    quantity: integer('quantity').notNull(), // Count of single item units
    location: varchar('location', { length: 100 }), // e.g. 'Fridge 1', 'Dry Shelf 2'
    expirationDate: timestamp('expiration_date'),

    status: varchar('status', { length: 50 })
      .$type<'in_stock' | 'reserved' | 'picked' | 'shipped' | 'wasted'>()
      .default('in_stock')
      .notNull(),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    itemIdx: index('idx_inventory_item_id').on(t.itemId),
    orderIdx: index('idx_inventory_order_id').on(t.distributorOrderId),
  }),
);

export type Inventory = typeof inventory.$inferSelect;
export type NewInventory = typeof inventory.$inferInsert;
