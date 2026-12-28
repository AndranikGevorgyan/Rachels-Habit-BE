import { z } from 'zod';
import { ORDER_STATUSES } from '../shared/constants';

const statusTransform = (val: unknown) => {
  if (typeof val !== 'string') return val;
  switch (val) {
    case 'pending':
      return 'requested';
    case 'processing':
      return 'packing';
    case 'dispatched':
      return 'on_route';
    case 'completed':
      return 'archived';
    default:
      return val;
  }
};

const OrderStatusSchema = z.preprocess(statusTransform, z.enum(ORDER_STATUSES));

const optionalBooleanQuerySchema = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return val;
}, z.boolean().optional());

export const getOrdersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(1000).default(100),
    category: z.string().optional(),
    status: OrderStatusSchema.optional(),
    type: z.enum(['standard', 'distributor']).optional(),
    deliveryDate: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    weeksBack: z.coerce.number().int().min(0).max(52).optional(),
    paymentStatus: z.enum(['unpaid', 'paid', 'failed', 'refunded', 'cancelled']).optional(),
    stripePaymentIntentId: z.string().optional(),
    quickbooksInvoiceId: z.string().optional(),
    search: z.string().optional(),
    orderCode: z.string().optional(),
    deliveryCode: z.string().optional(),
    customerCode: z.string().optional(),
    userCode: z.string().optional(),
    itemCode: z.string().optional(),
    distributorCode: z.string().optional(),
    export: z.enum(['csv']).optional(),
    active: optionalBooleanQuerySchema,
    pendingStorage: optionalBooleanQuerySchema,
    packerId: z.string().uuid('Packer ID must be a valid UUID').optional(),
  }),
});

export const createOrderSchema = z.object({
  body: z.object({
    type: z.enum(['standard', 'distributor']).default('standard'),
    customerId: z.string().uuid('Customer ID must be a valid UUID').optional(),
    distributorId: z.string().uuid('Distributor ID must be a valid UUID').optional(),
    communicationChannel: z.enum(['quickbooks']).optional(),
    deliveryDate: z.string().datetime('Must be a valid ISO datetime').optional(),
    deliveryCode: z.string().optional(),
    customerNotes: z.string().nullable().optional(),
    deliveryNotes: z.string().nullable().optional(),
    customerNote: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Product ID must be a valid UUID'),
          quantity: z.number().positive('Quantity must be positive'),
          frequency: z.enum(['one_time', 'weekly']).default('one_time'),
          preOrderInformation: z.string().optional().nullable(),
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

export const assignPackerSchema = z.object({
  body: z.object({
    packerId: z.string().uuid('Packer ID must be a valid UUID'),
  }),
});

export const assignCoolerSchema = z.object({
  body: z
    .object({
      coolerId: z.string().nullable().optional(),
      coolerCode: z.string().nullable().optional(),
      packingNotes: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
      coolers: z
        .array(
          z
            .object({
              coolerId: z.string().optional(),
              coolerCode: z.string().optional(),
              productIds: z.array(z.string().uuid('Product ID must be a valid UUID')),
            })
            .refine((c) => Boolean(c.coolerId || c.coolerCode), {
              message: 'Each cooler entry must include coolerCode or coolerId',
              path: ['coolerCode'],
            }),
        )
        .min(1, 'At least one cooler assignment is required')
        .optional(),
    })
    .refine(
      (data) =>
        data.coolerId !== undefined ||
        data.coolerCode !== undefined ||
        (data.coolers && data.coolers.length > 0),
      {
        message: 'Provide a global coolerCode / coolerId or legacy coolers array',
        path: ['coolerCode'],
      },
    ),
});

export const editOrderSchema = z.object({
  body: z.object({
    distributorId: z.string().uuid('Distributor ID must be a valid UUID').optional(),
    communicationChannel: z.enum(['quickbooks']).optional(),
    status: OrderStatusSchema.optional(),
    deliveryDate: z.string().optional(),
    deliveryCode: z.string().optional(),
    packingNotes: z.string().nullable().optional(),
    customerNotes: z.string().nullable().optional(),
    deliveryNotes: z.string().nullable().optional(),
    customerNote: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Product ID must be a valid UUID'),
          quantity: z.number().positive('Quantity must be positive'),
          frequency: z.enum(['one_time', 'weekly']).default('one_time'),
          preOrderInformation: z.string().optional().nullable(),
        }),
      )
      .optional(),
  }),
});

export const addOrderItemSchema = z.object({
  body: z
    .object({
      productId: z.string().uuid('Product ID must be a valid UUID').optional(),
      itemId: z.string().uuid('Item ID must be a valid UUID').optional(),
      quantity: z.number().positive('Quantity must be greater than 0'),
      frequency: z.enum(['one_time', 'weekly']).optional(),
      preOrderInformation: z.string().optional().nullable(),
    })
    .refine((data) => Boolean(data.productId || data.itemId), {
      message: 'Either productId or itemId must be provided',
      path: ['productId'],
    }),
});

export const updateOrderItemQuantitySchema = z.object({
  body: z
    .object({
      quantity: z.number().nonnegative('Quantity must be 0 or greater').optional(),
      delta: z
        .number()
        .refine((v) => v !== 0, 'Delta must be non-zero')
        .optional(),
      frequency: z.enum(['one_time', 'weekly']).optional(),
      preOrderInformation: z.string().optional().nullable(),
    })
    .refine((data) => !(data.quantity !== undefined && data.delta !== undefined), {
      message: 'Provide either quantity (absolute) or delta (relative change), not both',
      path: ['delta'],
    })
    .refine(
      (data) =>
        data.quantity !== undefined ||
        data.delta !== undefined ||
        data.frequency !== undefined ||
        data.preOrderInformation !== undefined,
      {
        message:
          'At least one of quantity, delta, frequency, or preOrderInformation must be provided',
        path: ['quantity'],
      },
    ),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>['body'];
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>['body'];
export type AssignOrderInput = z.infer<typeof assignOrderSchema>['body'];
export type AssignPackerInput = z.infer<typeof assignPackerSchema>['body'];
export type GetOrdersQueryInput = z.infer<typeof getOrdersQuerySchema>['query'];
export type EditOrderInput = z.infer<typeof editOrderSchema>['body'];
export type AddOrderItemInput = z.infer<typeof addOrderItemSchema>['body'];
export type UpdateOrderItemQuantityInput = z.infer<typeof updateOrderItemQuantitySchema>['body'];

export const packOrderItemSchema = z.object({
  body: z.object({
    coolerId: z.string().nullable().optional(),
    coolerCode: z.string().nullable().optional(),
    inventoryRecordId: z.string().uuid('Inventory Record ID must be a valid UUID').optional(),
    packed: z.boolean().optional(),
    take: z.number().min(0, 'Take quantity cannot be negative').optional(),
    packedQuantity: z.number().min(0, 'Packed quantity cannot be negative').optional(),
    quantity: z.number().min(0, 'Quantity cannot be negative').optional(),
    saveOnly: z.boolean().optional(),
    picks: z
      .array(
        z.object({
          inventoryRecordId: z.string().uuid('Inventory Record ID must be a valid UUID'),
          quantity: z.number().positive('Pick quantity must be greater than 0'),
        }),
      )
      .optional(),
  }),
});

export const saveOrderPackingSchema = z.object({
  body: z.object({
    coolerId: z.string().nullable().optional(),
    coolerCode: z.string().nullable().optional(),
    packingNotes: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    packerId: z.string().uuid('Packer ID must be a valid UUID').nullable().optional(),
    items: z
      .array(
        z
          .object({
            productId: z.string().uuid('Product ID must be a valid UUID').optional(),
            itemId: z.string().uuid('Item ID must be a valid UUID').optional(),
            itemCode: z.string().optional(),
            take: z.number().min(0, 'Take quantity cannot be negative').optional(),
            packedQuantity: z.number().min(0, 'Packed quantity cannot be negative').optional(),
            quantity: z.number().min(0, 'Quantity cannot be negative').optional(),
            packed: z.boolean().optional(),
            inventoryRecordId: z
              .string()
              .uuid('Inventory Record ID must be a valid UUID')
              .optional(),
            picks: z
              .array(
                z.object({
                  inventoryRecordId: z.string().uuid('Inventory Record ID must be a valid UUID'),
                  quantity: z.number().positive('Pick quantity must be greater than 0'),
                }),
              )
              .optional(),
          })
          .refine((item) => Boolean(item.productId || item.itemId || item.itemCode), {
            message: 'Each item must include productId, itemId, or itemCode',
            path: ['productId'],
          }),
      )
      .optional(),
  }),
});

export type PackOrderItemInput = z.infer<typeof packOrderItemSchema>['body'];
export type SaveOrderPackingInput = z.infer<typeof saveOrderPackingSchema>['body'];

export const updateCustomerNotesSchema = z.object({
  body: z
    .object({
      customerNotes: z.string().nullable().optional(),
      deliveryNotes: z.string().nullable().optional(),
      customerNote: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
    })
    .refine(
      (data) =>
        data.customerNotes !== undefined ||
        data.deliveryNotes !== undefined ||
        data.customerNote !== undefined ||
        data.notes !== undefined ||
        data.note !== undefined,
      {
        message: 'Provide customerNotes (or deliveryNotes / notes) to update',
        path: ['customerNotes'],
      },
    ),
});

export type UpdateCustomerNotesInput = z.infer<typeof updateCustomerNotesSchema>['body'];

export const getWeeklyLimitQuerySchema = z.object({
  query: z.object({
    deliveryDate: z.string().optional(),
  }),
});

export const getOrderDeliveryDatesQuerySchema = z.object({
  query: z.object({
    type: z.enum(['standard', 'distributor']).optional(),
    weeksBack: z.coerce.number().int().min(0).max(52).default(3),
  }),
});

export type GetOrderDeliveryDatesQueryInput = z.infer<
  typeof getOrderDeliveryDatesQuerySchema
>['query'];

export const updateWeeklyLimitSchema = z.object({
  body: z.object({
    limit: z
      .number({ required_error: 'limit is required' })
      .int('limit must be an integer')
      .min(1, 'limit must be at least 1'),
  }),
});

export type GetWeeklyLimitQueryInput = z.infer<typeof getWeeklyLimitQuerySchema>['query'];
export type UpdateWeeklyLimitInput = z.infer<typeof updateWeeklyLimitSchema>['body'];
