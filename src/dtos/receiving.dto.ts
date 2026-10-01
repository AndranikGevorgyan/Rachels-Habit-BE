import { z } from 'zod';

export const validateItemSchema = z
  .object({
    productId: z.string().uuid(),
    status: z.enum(['accepted', 'rejected']),
    reason: z.enum(['Wrong Item', 'Damaged', 'Not Fresh', 'Missing Exp Date']).optional(),
    evidenceUrl: z.string().url().optional(),
    expirationDate: z.string().datetime().optional(),
  })
  .refine(
    (data) => {
      if (data.status === 'rejected') {
        return data.reason !== undefined && data.evidenceUrl !== undefined;
      }
      return true;
    },
    {
      message: "Reason and evidenceUrl are required when status is 'rejected'",
      path: ['status'], // Points to status or we could point to reason
    },
  );

export const validateDeliverySchema = z.object({
  body: z.object({
    items: z.array(validateItemSchema).min(1),
  }),
});

export type ValidateDeliveryInput = z.infer<typeof validateDeliverySchema>['body'];
