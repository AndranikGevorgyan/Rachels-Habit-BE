import { pgTable, uuid, varchar, timestamp, jsonb, text } from 'drizzle-orm/pg-core';

export const distributors = pgTable('distributors', {
  id: uuid('id').defaultRandom().primaryKey(),
  distributorCode: varchar('distributor_code', { length: 50 }).notNull().unique(), // e.g. DIS-10001
  name: varchar('name', { length: 255 }).notNull(),
  address: varchar('address', { length: 255 }),
  contactEmail: varchar('contact_email', { length: 255 }),
  quickbooksCustomerId: varchar('quickbooks_customer_id', { length: 255 }),
  status: varchar('status', { length: 50 }).default('active').notNull(),
  city: varchar('city', { length: 100 }),
  state: varchar('state', { length: 100 }),
  zipCode: varchar('zip_code', { length: 50 }),
  paymentTerms: varchar('payment_terms', { length: 50 }), // e.g. NET-30
  deliverySchedule: jsonb('delivery_schedule'), // array of { day: string, time: string }
  contacts: jsonb('contacts'), // array of { firstName, lastName, phone, email, role, isPrimary }
  documents: jsonb('documents'), // array of { fileUrl, name, size }
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type Distributor = typeof distributors.$inferSelect;
export type NewDistributor = typeof distributors.$inferInsert;
