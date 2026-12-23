import {
  pgTable,
  uuid,
  varchar,
  doublePrecision,
  timestamp,
  text,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './user.entity';
import { products } from './product.entity';

export type CartItemStatus = 'active' | 'unavailable';
export type CartUnavailableReason = 'product_disabled' | 'out_of_stock';

export const carts = pgTable('carts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cartId: uuid('cart_id')
      .references(() => carts.id, { onDelete: 'cascade' })
      .notNull(),
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: doublePrecision('quantity').notNull(),
    frequency: varchar('frequency', { length: 50 })
      .$type<'one_time' | 'weekly'>()
      .default('one_time')
      .notNull(),
    preOrderInformation: text('pre_order_information'),

    status: varchar('status', { length: 30 }).$type<CartItemStatus>().default('active').notNull(),
    unavailableReason: varchar('unavailable_reason', { length: 50 }).$type<CartUnavailableReason>(),
    unavailableMessage: text('unavailable_message'),
    removedAt: timestamp('removed_at'),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    cartProductUniqueIdx: uniqueIndex('idx_cart_items_cart_product').on(t.cartId, t.productId),
    productIdx: index('idx_cart_items_product_id').on(t.productId),
    statusIdx: index('idx_cart_items_status').on(t.status),
  }),
);

export type Cart = typeof carts.$inferSelect;
export type NewCart = typeof carts.$inferInsert;
export type CartItem = typeof cartItems.$inferSelect;
export type NewCartItem = typeof cartItems.$inferInsert;
