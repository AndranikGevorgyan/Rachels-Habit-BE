import { pgTable, uuid, varchar, text, integer, timestamp } from 'drizzle-orm/pg-core';

export const notificationRules = pgTable('notification_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  notificationCode: varchar('notification_code', { length: 50 }).unique(),
  title: varchar('title', { length: 255 }).notNull(),
  subtext: text('subtext').notNull(),
  action: varchar('action', { length: 255 }).notNull(),
  httpMethod: varchar('http_method', { length: 10 }).notNull(),
  scheduleDelay: integer('schedule_delay').notNull(),
  scheduleUnit: varchar('schedule_unit', { length: 20 }).default('minutes').notNull(), // 'minutes', 'hours', 'days', 'weeks'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type NotificationRule = typeof notificationRules.$inferSelect;
export type NewNotificationRule = typeof notificationRules.$inferInsert;
