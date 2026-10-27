import { z } from 'zod';

export const validateItemSchema = z
  .object({
    productId: z.string().uuid(),
    status: z.enum(['accepted', 'rejected']),
    quantity: z.number().nonnegative().optional(),
    acceptedQuantity: z.number().nonnegative().optional(),
    rejectedQuantity: z.number().nonnegative().optional(),
    reasons: z.array(z.enum(['Wrong Item', 'Damaged', 'Not Fresh', 'Missing Exp Date'])).optional(),
    evidenceUrls: z.array(z.string().url()).max(3, 'Cannot upload more than 3 photos').optional(),
    expirationDate: z.string().datetime().optional(),
  })
  .refine(
    (data) => {
      if (
        data.status === 'rejected' ||
        (data.rejectedQuantity !== undefined && data.rejectedQuantity > 0)
      ) {
        return (
          data.reasons !== undefined &&
          data.reasons.length > 0 &&
          data.evidenceUrls !== undefined &&
          data.evidenceUrls.length > 0
        );
      }
      return true;
    },
    {
      message: "At least one reason and one evidence photo are required when status is 'rejected'",
      path: ['status'],
    },
  );

export const validateDeliverySchema = z.object({
  body: z.object({
    items: z.array(validateItemSchema).min(1),
  }),
});

export type ValidateDeliveryInput = z.infer<typeof validateDeliverySchema>['body'];
