import { pgTable, uuid, varchar, timestamp, text, index } from 'drizzle-orm/pg-core';
import { distributors } from './distributor.entity';

export const sources = pgTable(
  'sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceCode: varchar('source_code', { length: 50 }).notNull().unique(), // e.g. SOR-00001
    name: varchar('name', { length: 255 }).notNull(),
    address: varchar('address', { length: 255 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    zipCode: varchar('zip_code', { length: 50 }),
    logoUrl: varchar('logo_url', { length: 500 }),
    description: text('description'),
    distributorId: uuid('distributor_id')
      .references(() => distributors.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    distributorIdx: index('idx_sources_distributor_id').on(t.distributorId),
  }),
);

export type Source = typeof sources.$inferSelect;
export type NewSource = typeof sources.$inferInsert;
