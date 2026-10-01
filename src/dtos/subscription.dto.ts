import { z } from 'zod';

export const updateSubscriptionItemsSchema = z.object({
  body: z.object({
    items: z.array(
      z.object({
        productId: z.string().uuid('Invalid product ID'),
        quantity: z.number().positive('Quantity must be greater than 0'),
      }),
    ),
  }),
});

export type UpdateSubscriptionItemsInput = z.infer<typeof updateSubscriptionItemsSchema>['body'];

export const createSubscriptionSchema = z.object({
  body: z.object({
    type: z.enum(['standard', 'distributor']).default('standard'),
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Invalid product ID'),
          quantity: z.number().positive('Quantity must be greater than 0'),
        }),
      )
      .min(1, 'Subscription must contain at least one item'),
  }),
});

export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>['body'];
