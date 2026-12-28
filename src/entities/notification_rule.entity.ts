import { pgTable, uuid, varchar, text, integer, timestamp } from 'drizzle-orm/pg-core';

export const notificationRules = pgTable('notification_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  notificationCode: varchar('notification_code', { length: 50 }).unique(),
  title: varchar('title', { length: 255 }).notNull(),
  subtext: text('subtext').notNull(),
  trigger: varchar('trigger', { length: 255 }),
  action: varchar('action', { length: 255 }).notNull(),
  httpMethod: varchar('http_method', { length: 10 }).notNull(),
  timing: varchar('timing', { length: 20 }).$type<'before' | 'after'>().default('after').notNull(),
  scheduleDelay: integer('schedule_delay').notNull(),
  scheduleUnit: varchar('schedule_unit', { length: 20 }).default('minutes').notNull(), // 'seconds', 'minutes', 'hours', 'days', 'weeks'
  iconUrl: varchar('icon_url', { length: 500 }),
  targetStatus: varchar('target_status', { length: 50 }),
  category: varchar('category', { length: 50 }).default('orderUpdates'),
  lastSentAt: timestamp('last_sent_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type NotificationRule = typeof notificationRules.$inferSelect;
export type NewNotificationRule = typeof notificationRules.$inferInsert;
