import { pgTable, varchar, timestamp } from 'drizzle-orm/pg-core';

export const settings = pgTable('settings', {
  key: varchar('key', { length: 255 }).primaryKey(),
  value: varchar('value', { length: 8192 }).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type Setting = typeof settings.$inferSelect;
export type NewSetting = typeof settings.$inferInsert;
