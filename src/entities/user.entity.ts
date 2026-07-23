import { pgTable, uuid, varchar, timestamp, boolean } from 'drizzle-orm/pg-core';
import { roles } from './role.entity';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  password: varchar('password', { length: 255 }), // nullable for social logins
  name: varchar('name', { length: 255 }).notNull(),
  roleId: uuid('role_id')
    .references(() => roles.id)
    .notNull(),
  authProvider: varchar('auth_provider', { length: 50 })
    .$type<'email' | 'google' | 'apple'>()
    .default('email')
    .notNull(),
  providerId: varchar('provider_id', { length: 255 }), // ID returned by OAuth provider
  isSubscribed: boolean('is_subscribed').default(false).notNull(),
  pushToken: varchar('push_token', { length: 255 }),
  isBlocked: boolean('is_blocked').default(false).notNull(),
  status: varchar('status', { length: 50 }).default('regular').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export interface UserWithRole extends User {
  role: string;
  permissions: string[];
}
