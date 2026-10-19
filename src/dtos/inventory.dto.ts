import { z } from 'zod';

export const createInventorySchema = z.object({
  body: z.object({
    itemId: z.string().uuid('Item is required'),
    distributorOrderId: z.string().uuid().optional(),
    quantity: z.number().int().nonnegative('Quantity must be positive'),
    location: z.string().optional(),
    expirationDate: z.string().datetime().optional(),
    status: z.enum(['in_stock', 'reserved', 'picked', 'shipped', 'wasted']).default('in_stock'),
  }),
});

export const updateInventorySchema = z.object({
  body: createInventorySchema.shape.body.partial(),
});

export type CreateInventoryInput = z.infer<typeof createInventorySchema>['body'];
export type UpdateInventoryInput = z.infer<typeof updateInventorySchema>['body'];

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
