import { pgTable, uuid, varchar, integer, timestamp, primaryKey } from 'drizzle-orm/pg-core';
import { users } from './user.entity';
import { products } from './product.entity';

export const orders = pgTable('orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  customerId: uuid('customer_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  assignedStaffId: uuid('assigned_staff_id').references(() => users.id, { onDelete: 'set null' }),
  status: varchar('status', { length: 50 })
    .$type<'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled'>()
    .default('pending')
    .notNull(),
  totalPrice: integer('total_price').notNull(), // totalPrice in cents
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orderItems = pgTable(
  'order_items',
  {
    orderId: uuid('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'restrict' })
      .notNull(),
    quantity: integer('quantity').notNull(),
    price: integer('price').notNull(), // price in cents at purchase time
    cost: integer('cost').default(0).notNull(), // cost in cents at purchase time
  },
  (t) => ({
    pk: primaryKey({ columns: [t.orderId, t.productId] }),
  }),
);

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

export type OrderItem = typeof orderItems.$inferSelect;
export type NewOrderItem = typeof orderItems.$inferInsert;

export const orderUsers = pgTable(
  'order_users',
  {
    orderId: uuid('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: varchar('role', { length: 50 })
      .$type<'customer' | 'admin' | 'warehouse' | 'driver'>()
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.orderId, t.userId, t.role] }),
  }),
);

export type OrderUser = typeof orderUsers.$inferSelect;
export type NewOrderUser = typeof orderUsers.$inferInsert;

export interface OrderWithDetails extends Order {
  items: {
    productId: string;
    name: string;
    quantity: number;
    price: number;
    cost: number;
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    role: 'customer' | 'admin' | 'warehouse' | 'driver';
  }[];
}
