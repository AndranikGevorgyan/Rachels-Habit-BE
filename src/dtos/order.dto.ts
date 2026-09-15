import { z } from 'zod';

const statusTransform = (val: unknown) => {
  if (typeof val !== 'string') return val;
  switch (val) {
    case 'pending':
      return 'requested';
    case 'processing':
      return 'packing';
    case 'dispatched':
      return 'on_route';
    default:
      return val;
  }
};

const OrderStatusSchema = z.preprocess(
  statusTransform,
  z.enum([
    'requested',
    'packing',
    'on_route',
    'delivered',
    'cooler_pickup',
    'return',
    'cancelled',
    'archived',
  ]),
);

export const getOrdersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    category: z.string().optional(),
    status: OrderStatusSchema.optional(),
    type: z.enum(['standard', 'distributor']).optional(),
    deliveryDate: z.string().optional(),
    paymentStatus: z.enum(['unpaid', 'paid', 'failed']).optional(),
    stripePaymentIntentId: z.string().optional(),
    quickbooksInvoiceId: z.string().optional(),

    // Packer workflow updates
    packerId: z.string().uuid().nullable().optional(),
    coolerId: z.string().uuid().nullable().optional(),
    packingStartedAt: z.string().datetime().nullable().optional(),
    coolerReadyAt: z.string().datetime().nullable().optional(),
    loadedAt: z.string().datetime().nullable().optional(),

    // Receiver workflow updates
    receivedAt: z.string().datetime().nullable().optional(),
    validatedAt: z.string().datetime().nullable().optional(),
  }),
});

export const createOrderSchema = z.object({
  body: z.object({
    type: z.enum(['standard', 'distributor']).default('standard'),
    customerId: z.string().uuid('Customer ID must be a valid UUID').optional(),
    distributorId: z.string().uuid('Distributor ID must be a valid UUID').optional(),
    communicationChannel: z.enum(['quickbooks']).optional(),
    deliveryDate: z.string().datetime('Must be a valid ISO datetime').optional(),
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Product ID must be a valid UUID'),
          quantity: z.number().positive('Quantity must be positive'),
          frequency: z.enum(['one_time', 'weekly']).default('one_time'),
        }),
      )
      .min(1, 'Order must contain at least one item'),
  }),
});

export const updateOrderStatusSchema = z.object({
  body: z.object({
    status: OrderStatusSchema,
  }),
});

export const assignOrderSchema = z.object({
  body: z.object({
    assignedStaffId: z.string().uuid('Staff ID must be a valid UUID'),
  }),
});

export const assignCoolerSchema = z.object({
  body: z.object({
    coolerId: z.string().uuid('Cooler ID must be a valid UUID'),
  }),
});

export const editOrderSchema = z.object({
  body: z.object({
    distributorId: z.string().uuid('Distributor ID must be a valid UUID').optional(),
    communicationChannel: z.enum(['quickbooks']).optional(),
    status: OrderStatusSchema.optional(),
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Product ID must be a valid UUID'),
          quantity: z.number().positive('Quantity must be positive'),
          frequency: z.enum(['one_time', 'weekly']).default('one_time'),
        }),
      )
      .min(1, 'Order must contain at least one item')
      .optional(),
  }),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>['body'];
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>['body'];
export type AssignOrderInput = z.infer<typeof assignOrderSchema>['body'];
export type GetOrdersQueryInput = z.infer<typeof getOrdersQuerySchema>['query'];
export type EditOrderInput = z.infer<typeof editOrderSchema>['body'];
