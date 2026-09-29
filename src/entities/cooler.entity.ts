import { pgTable, uuid, varchar, timestamp } from 'drizzle-orm/pg-core';
import { users } from './user.entity';

export const coolers = pgTable('coolers', {
  id: uuid('id').defaultRandom().primaryKey(),
  coolerCode: varchar('cooler_code', { length: 50 }).notNull().unique(),
  status: varchar('status', { length: 50 })
    .$type<'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP'>()
    .default('IN_USE')
    .notNull(),
  customerId: uuid('customer_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type Cooler = typeof coolers.$inferSelect;
export type NewCooler = typeof coolers.$inferInsert;
