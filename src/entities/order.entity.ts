import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  primaryKey,
  doublePrecision,
  serial,
  index,
  boolean,
  jsonb,
  text,
} from 'drizzle-orm/pg-core';
import { users } from './user.entity';
import { products } from './product.entity';
import { roles } from './role.entity';
import { coolers } from './cooler.entity';
import { distributors } from './distributor.entity';
import { inventory } from './inventory.entity';

export interface OrderUnavailableItem {
  productId: string;
  name: string;
  merchandisingName?: string | null;
  requestedQuantity: number;
  availableQuantity?: number;
  reason: 'product_disabled' | 'out_of_stock' | 'insufficient_stock' | 'not_found';
  message: string;
  disabled: true;
  excludedAt: string;
}

export const orders = pgTable('orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderCode: varchar('order_code', { length: 50 }).unique(),
  orderNumber: serial('order_number').notNull(),
  type: varchar('type', { length: 50 })
    .$type<'standard' | 'distributor'>()
    .default('standard')
    .notNull(),
  distributorId: uuid('distributor_id').references(() => distributors.id, {
    onDelete: 'set null',
  }),
  communicationChannel: varchar('communication_channel', { length: 50 }).$type<'quickbooks'>(),
  status: varchar('status', { length: 50 })
    .$type<
      | 'requested'
      | 'packing'
      | 'cooler_ready'
      | 'loaded'
      | 'on_route'
      | 'delivered'
      | 'cooler_pickup'
      | 'return'
      | 'cancelled'
      | 'archived'
    >()
    .default('requested')
    .notNull(),
  quickbooksInvoiceId: varchar('quickbooks_invoice_id', { length: 255 }),
  totalPrice: integer('total_price').notNull(), // totalPrice in cents
  tax: integer('tax').default(0).notNull(), // tax in cents (1% Virginia grocery tax on standard orders)
  deliveryFee: integer('delivery_fee').default(0).notNull(), // deliveryFee in cents
  deliveryDate: timestamp('delivery_date').notNull(),
  paymentStatus: varchar('payment_status', { length: 50 })
    .$type<'unpaid' | 'paid' | 'failed' | 'refunded' | 'cancelled'>()
    .default('unpaid')
    .notNull(),
  stripePaymentIntentId: varchar('stripe_payment_intent_id', { length: 255 }),
  deliveryCode: varchar('delivery_code', { length: 255 }),

  // Packer & delivery notes tracking fields
  packerId: uuid('packer_id').references(() => users.id),
  coolerId: uuid('cooler_id').references(() => coolers.id),
  packingNotes: text('packing_notes'),
  customerNotes: text('customer_notes'),
  packingStartedAt: timestamp('packing_started_at'),
  coolerReadyAt: timestamp('cooler_ready_at'),
  loadedAt: timestamp('loaded_at'),
  onRouteAt: timestamp('on_route_at'),
  deliveredAt: timestamp('delivered_at'),
  coolerPickedUpAt: timestamp('cooler_pickup_at'),
  returnedAt: timestamp('returned_at'),
  cancelledAt: timestamp('cancelled_at'),
  archivedAt: timestamp('archived_at'),

  // Receiver tracking fields
  receivedAt: timestamp('received_at'),
  validatedAt: timestamp('validated_at'),

  // Products excluded during order creation or removed when product saleMode='remove_from_orders'
  unavailableItems: jsonb('unavailable_items')
    .$type<OrderUnavailableItem[]>()
    .default([])
    .notNull(),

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
    quantity: doublePrecision('quantity').notNull(),
    price: integer('price').notNull(), // price in cents at purchase time
    cost: integer('cost').default(0).notNull(), // cost in cents at purchase time
    frequency: varchar('frequency', { length: 50 })
      .$type<'one_time' | 'weekly'>()
      .default('one_time')
      .notNull(),

    // Packing fields
    coolerId: uuid('cooler_id').references(() => coolers.id, { onDelete: 'set null' }),
    inventoryRecordId: uuid('inventory_record_id').references(() => inventory.id, {
      onDelete: 'set null',
    }),
    packed: boolean('packed').default(false).notNull(),
    packedQuantity: doublePrecision('packed_quantity'),
    picks:
      jsonb('picks').$type<{ inventoryRecordId: string; location: string; quantity: number }[]>(),
    preOrderInformation: text('pre_order_information'),

    // Validation fields for distributor receiving
    status: varchar('status', { length: 50 }).$type<'accepted' | 'rejected'>(),
    reasons: jsonb('reasons').$type<string[]>(),
    evidenceUrls: jsonb('evidence_urls').$type<string[]>(),
    expirationDate: timestamp('expiration_date'),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.orderId, t.productId] }),
    orderIdx: index('idx_order_items_order_id').on(t.orderId),
    productIdx: index('idx_order_items_product_id').on(t.productId),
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
    roleId: uuid('role_id')
      .references(() => roles.id)
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.orderId, t.userId, t.roleId] }),
    orderIdx: index('idx_order_users_order_id').on(t.orderId),
    userIdx: index('idx_order_users_user_id').on(t.userId),
  }),
);

export type OrderUser = typeof orderUsers.$inferSelect;
export type NewOrderUser = typeof orderUsers.$inferInsert;

export interface AvailableInventoryLocation {
  id: string;
  location: string;
  quantity: number;
  expirationDate?: Date | null;
}

export interface OrderWithDetails extends Order {
  orderCutoffDate?: Date | null;
  subtotal?: number;
  grandTotal?: number;
  deliveryNotes?: string | null;
  hasUnavailableItems?: boolean;
  unavailableItems: OrderUnavailableItem[];
  items: {
    productId: string;
    name: string;
    merchandisingName?: string | null;
    merchandiseWeight?: string;
    totalCaseWeight?: string;
    total_case_weight?: string;
    quantity: number;
    contents?: number | null;
    qtyPerUnit?: number | null;
    unpackedQuantity?: number | null;
    quantityAfterUnpack?: number | null;
    price: number;
    cost: number;
    frequency: 'one_time' | 'weekly';
    unit?: string | null;
    buyingUnit?: string | null;
    singleItemUnit?: string | null;
    sourceName?: string | null;
    sourceId?: string | null;
    categoryId?: string | null;
    categoryName?: string | null;
    categoryPosition?: number | null;
    subcategoryId?: string | null;
    subcategoryName?: string | null;
    subcategoryPosition?: number | null;
    itemCode?: string | null;
    itemId?: string | null;
    status?: 'accepted' | 'rejected' | null;
    reasons?: string[] | null;
    evidenceUrls?: string[] | null;
    expirationDate?: Date | null;
    coolerId?: string | null;
    inventoryRecordId?: string | null;
    packed?: boolean;
    packedQuantity?: number | null;
    picks?: { inventoryRecordId: string; location: string; quantity: number }[] | null;
    preOrderInformation?: string | null;
    availableLocations?: AvailableInventoryLocation[];
    totalAvailableQuantity?: number;
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    userCode?: string | null;
    customerCode?: string | null;
    role: string;
    phoneNumber?: string | null;
    address?: string | null;
    aptUnit?: string | null;
    city?: string | null;
    state?: string | null;
    zipCode?: string | null;
  }[];
  customer?: {
    id: string;
    customerCode?: string | null;
    firstName: string;
    lastName: string;
    name: string;
    email: string;
    address?: string | null;
    aptUnit?: string | null;
    city?: string | null;
    state?: string | null;
    zipCode?: string | null;
  } | null;
  code: string;
  packer?: {
    id: string;
    name: string;
    packerCode?: string | null;
  } | null;
  cooler?: {
    id: string;
    coolerCode: string;
  } | null;
  coolerCode?: string | null;
  coolers?: {
    id: string;
    coolerCode: string;
  }[];
  customerDeliveryDate?: Date | null;
  distributorDeliveryDate?: Date | null;
  distributor?: {
    name: string;
    distributorCode?: string | null;
    zipCode?: string | null;
    deliverySchedule?: unknown;
  } | null;
}
