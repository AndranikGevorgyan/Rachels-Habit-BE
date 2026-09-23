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
