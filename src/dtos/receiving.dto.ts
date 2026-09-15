import { z } from 'zod';

export const validateItemSchema = z.object({
  productId: z.string().uuid(),
  status: z.enum(['accepted', 'rejected']),
  reason: z.string().optional(),
  evidenceUrl: z.string().url().optional(),
});

export const validateDeliverySchema = z.object({
  body: z.object({
    items: z.array(validateItemSchema).min(1),
  }),
});

export type ValidateDeliveryInput = z.infer<typeof validateDeliverySchema>['body'];
