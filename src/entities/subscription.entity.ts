import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  primaryKey,
  doublePrecision,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './user.entity';
import { distributors } from './distributor.entity';
import { products } from './product.entity';

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  distributorId: uuid('distributor_id').references(() => distributors.id, {
    onDelete: 'set null',
  }),
  type: varchar('type', { length: 50 })
    .$type<'standard' | 'distributor'>()
    .default('standard')
    .notNull(),
  communicationChannel: varchar('communication_channel', { length: 50 }).$type<'quickbooks'>(),
  status: varchar('status', { length: 50 })
    .$type<'active' | 'skipped' | 'cancelled'>()
    .default('active')
    .notNull(),
  nextDeliveryDate: timestamp('next_delivery_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionItems = pgTable(
  'subscription_items',
  {
    subscriptionId: uuid('subscription_id')
      .references(() => subscriptions.id, { onDelete: 'cascade' })
      .notNull(),
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'restrict' })
      .notNull(),
    quantity: doublePrecision('quantity').notNull(),
    price: integer('price').notNull(), // current locked price in cents
    cost: integer('cost').default(0).notNull(), // cost in cents
  },
  (t) => ({
    pk: primaryKey({ columns: [t.subscriptionId, t.productId] }),
    subscriptionIdx: index('idx_subscription_items_sub_id').on(t.subscriptionId),
    productIdx: index('idx_subscription_items_product_id').on(t.productId),
  }),
);

export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;

export type SubscriptionItem = typeof subscriptionItems.$inferSelect;
export type NewSubscriptionItem = typeof subscriptionItems.$inferInsert;
