import { z } from 'zod';

const inventoryStatusEnum = z.enum(['in_stock', 'reserved', 'picked', 'shipped', 'wasted']);

const optionalDateSchema = z
  .union([z.string().min(1), z.date()])
  .refine((val) => !isNaN(new Date(val).getTime()), {
    message: 'expirationDate must be a valid date or ISO datetime string',
  })
  .optional()
  .nullable();

export const createInventorySchema = z.object({
  body: z
    .object({
      itemId: z.string().uuid('Item ID must be a valid UUID').optional(),
      productId: z.string().uuid('Product ID must be a valid UUID').optional(),
      distributorOrderId: z.string().uuid().optional().nullable(),
      quantity: z.number().int().nonnegative('Quantity must be 0 or greater'),
      location: z.string().optional().nullable(),
      expirationDate: optionalDateSchema,
      status: inventoryStatusEnum.default('in_stock'),
    })
    .refine((data) => Boolean(data.itemId || data.productId), {
      message: 'Either itemId or productId must be provided',
      path: ['itemId'],
    }),
});

export const updateInventorySchema = z.object({
  body: z
    .object({
      itemId: z.string().uuid('Item ID must be a valid UUID').optional(),
      distributorOrderId: z.string().uuid().optional().nullable(),
      quantity: z.number().int().nonnegative('Quantity must be 0 or greater').optional(),
      delta: z
        .number()
        .int('Delta must be an integer')
        .refine((v) => v !== 0, 'Delta must be non-zero')
        .optional(),
      location: z.string().optional().nullable(),
      expirationDate: optionalDateSchema,
      status: inventoryStatusEnum.optional(),
      reason: z.string().max(500).optional(),
    })
    .refine((data) => !(data.quantity !== undefined && data.delta !== undefined), {
      message: 'Provide either quantity (absolute) or delta (relative adjustment), not both',
      path: ['delta'],
    }),
});

export const adjustInventorySchema = z.object({
  body: z
    .object({
      delta: z
        .number()
        .int('Delta must be an integer')
        .refine((v) => v !== 0, 'Adjustment delta must be non-zero')
        .optional(),
      operation: z.enum(['add', 'subtract']).optional(),
      quantity: z.number().int().positive('Quantity must be a positive integer').optional(),
      location: z.string().optional().nullable(),
      expirationDate: optionalDateSchema,
      status: inventoryStatusEnum.optional(),
      reason: z.string().max(500).optional(),
    })
    .refine(
      (data) =>
        data.delta !== undefined || (data.operation !== undefined && data.quantity !== undefined),
      {
        message:
          'Provide either delta (non-zero integer) or both operation (add/subtract) and quantity',
        path: ['delta'],
      },
    ),
});

export const adjustItemInventorySchema = z.object({
  body: z
    .object({
      itemId: z.string().uuid('Item ID must be a valid UUID').optional(),
      productId: z.string().uuid('Product ID must be a valid UUID').optional(),
      delta: z
        .number()
        .int('Delta must be an integer')
        .refine((v) => v !== 0, 'Adjustment delta must be non-zero')
        .optional(),
      operation: z.enum(['add', 'subtract']).optional(),
      quantity: z.number().int().positive('Quantity must be a positive integer').optional(),
      location: z.string().optional(),
      expirationDate: optionalDateSchema,
      status: inventoryStatusEnum.optional(),
      reason: z.string().max(500).optional(),
    })
    .refine((data) => Boolean(data.itemId || data.productId), {
      message: 'Either itemId or productId must be provided',
      path: ['itemId'],
    })
    .refine(
      (data) =>
        data.delta !== undefined || (data.operation !== undefined && data.quantity !== undefined),
      {
        message:
          'Provide either delta (non-zero integer) or both operation (add/subtract) and quantity',
        path: ['delta'],
      },
    ),
});

export type CreateInventoryInput = z.infer<typeof createInventorySchema>['body'];
export type UpdateInventoryInput = z.infer<typeof updateInventorySchema>['body'];
export type AdjustInventoryInput = z.infer<typeof adjustInventorySchema>['body'];
export type AdjustItemInventoryInput = z.infer<typeof adjustItemInventorySchema>['body'];

export const getInventoryQuerySchema = z.object({
  query: z.object({
    itemId: z.string().optional(),
    location: z.string().optional(),
    distributorOrderId: z.string().optional(),
    search: z.string().optional(),
    itemCode: z.string().optional(),
    orderCode: z.string().optional(),
    distributorCode: z.string().optional(),
  }),
});

export interface GetInventoryQueryInput {
  itemId?: string;
  location?: string;
  distributorOrderId?: string;
  search?: string;
  itemCode?: string;
  orderCode?: string;
  distributorCode?: string;
}

export const storeInventorySchema = z.object({
  body: z.object({
    distributorOrderId: z.string().uuid(),
    items: z
      .array(
        z
          .object({
            itemId: z.string().uuid().optional(),
            productId: z.string().uuid().optional(),
            quantity: z.number().int().positive(),
            location: z.string(),
            expirationDate: z.string().datetime().optional(),
          })
          .refine((data) => data.itemId || data.productId, {
            message: 'Either itemId or productId must be provided',
          }),
      )
      .min(1),
  }),
});

export const splitInventorySchema = z.object({
  body: z.object({
    splits: z
      .array(
        z.object({
          quantity: z.number().int().positive(),
          location: z.string(),
        }),
      )
      .min(1),
  }),
});

export type StoreInventoryInput = z.infer<typeof storeInventorySchema>['body'];
export type SplitInventoryInput = z.infer<typeof splitInventorySchema>['body'];
