import { z } from 'zod';

export const addCartItemSchema = z.object({
  body: z.object({
    productId: z.string().uuid('Product ID must be a valid UUID'),
    quantity: z.number().positive('Quantity must be greater than 0'),
    frequency: z.enum(['one_time', 'weekly']).default('one_time'),
    preOrderInformation: z.string().optional().nullable(),
  }),
});

export const updateCartItemSchema = z.object({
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

export const updateInventoryLimitSettingSchema = z.object({
  body: z
    .object({
      limitOrderQuantityToAvailableInventory: z.boolean().optional(),
      enabled: z.boolean().optional(),
    })
    .refine(
      (data) =>
        data.limitOrderQuantityToAvailableInventory !== undefined || data.enabled !== undefined,
      {
        message: 'limitOrderQuantityToAvailableInventory (boolean) is required',
        path: ['limitOrderQuantityToAvailableInventory'],
      },
    ),
});

export const checkoutCartSchema = z.object({
  body: z
    .object({
      deliveryDate: z.string().optional(),
      deliveryCode: z.string().optional(),
      customerNotes: z.string().nullable().optional(),
      deliveryNotes: z.string().nullable().optional(),
      customerNote: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
    })
    .optional()
    .default({}),
});

export type AddCartItemInput = z.infer<typeof addCartItemSchema>['body'];
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>['body'];
export type CheckoutCartInput = z.infer<typeof checkoutCartSchema>['body'];
export type UpdateInventoryLimitSettingInput = z.infer<
  typeof updateInventoryLimitSettingSchema
>['body'];
