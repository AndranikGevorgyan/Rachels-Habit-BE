import { pgTable, uuid, varchar, timestamp } from 'drizzle-orm/pg-core';

export const zipCodes = pgTable('zip_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  zipCode: varchar('zip_code', { length: 20 }).notNull().unique(),
  city: varchar('city', { length: 100 }),
  state: varchar('state', { length: 100 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type ZipCode = typeof zipCodes.$inferSelect;
export type NewZipCode = typeof zipCodes.$inferInsert;
