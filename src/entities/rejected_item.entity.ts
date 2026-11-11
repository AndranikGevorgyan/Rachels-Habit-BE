import { pgTable, uuid, integer, timestamp, index, jsonb, varchar } from 'drizzle-orm/pg-core';
import { orders } from './order.entity';
import { products } from './product.entity';

export const rejectedItems = pgTable(
  'rejected_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull(),
    reason: varchar('reason', { length: 255 }),
    evidenceUrl: varchar('evidence_url', { length: 512 }),
    reasons: jsonb('reasons').$type<string[]>(),
    evidenceUrls: jsonb('evidence_urls').$type<string[]>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    orderIdx: index('idx_rejected_items_order_id').on(t.orderId),
  }),
);

export type RejectedItem = typeof rejectedItems.$inferSelect;
export type NewRejectedItem = typeof rejectedItems.$inferInsert;
