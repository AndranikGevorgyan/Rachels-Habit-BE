import { pgTable, uuid, varchar, timestamp, boolean, index, jsonb } from 'drizzle-orm/pg-core';
import { roles } from './role.entity';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userCode: varchar('user_code', { length: 50 }).unique(),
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
    quickbooksCustomerId: varchar('quickbooks_customer_id', { length: 255 }),
    isBlocked: boolean('is_blocked').default(false).notNull(),
    status: varchar('status', { length: 50 }).default('regular').notNull(), // 'regular', 'inactive', 'pending_deletion', 'deleted'
    deletedAt: timestamp('deleted_at'),
    stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),

    // New Delivery Information Fields
    firstName: varchar('first_name', { length: 255 }),
    lastName: varchar('last_name', { length: 255 }),
    phoneNumber: varchar('phone_number', { length: 50 }),
    address: varchar('address', { length: 255 }),
    aptUnit: varchar('apt_unit', { length: 100 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    zipCode: varchar('zip_code', { length: 50 }),
    heardFrom: varchar('heard_from', { length: 255 }),

    // Link to Distributor if the user is a distributor employee
    distributorId: uuid('distributor_id'),

    // Personal permissions override (merges with role permissions)
    personalPermissions: jsonb('personal_permissions').$type<string[]>().default([]).notNull(),

    // User notification preferences / settings
    notificationPreferences: jsonb('notification_preferences').$type<UserNotificationPreferences>(),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    roleIdx: index('idx_users_role_id').on(t.roleId),
    distributorIdx: index('idx_users_distributor_id').on(t.distributorId),
  }),
);

export interface UserNotificationPreferences {
  orderUpdates?: boolean;
  deliveryReminders?: boolean;
  subscriptionAlerts?: boolean;
  promotions?: boolean;
  pushEnabled?: boolean;
}

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export interface UserWithRole extends User {
  role: string;
  permissions: string[];
  customerCode?: string | null;
  lastOrderDate?: Date | null;
  deliveryDate?: Date | null;
  orderCount?: number;
  totalAmount?: number;
  packerActiveOrderCount?: number;
}
