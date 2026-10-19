import { z } from 'zod';

export const getProductsQuerySchema = z.object({
  query: z.object({
    category: z.string().optional(),
    type: z.string().optional(),
    search: z.string().optional(),
    itemCode: z.string().optional(),
    productId: z.string().optional(),
    distributorCode: z.string().optional(),
    sourceCode: z.string().optional(),
    isLive: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => (val === 'true' ? true : val === 'false' ? false : undefined)),
    distributorId: z.string().uuid().optional(),
    sourceId: z.string().uuid().optional(),
  }),
});

export const createProductSchema = z.object({
  body: z.object({
    itemId: z.string().uuid('Valid item ID is required'),
    merchandisingName: z.string().min(1, 'Merchandising name is required'),
    description: z.string().optional(),
    sellingPrice: z
      .number()
      .int()
      .nonnegative('Selling price must be a non-negative integer in cents'),
    marginSugPrice: z.number().int().optional(),
    finalMargin: z.string().optional(),
    isLive: z.boolean().default(false),
    position: z.number().int().default(0),
    preOrderInformation: z.string().optional().nullable(),
  }),
});

export const updateProductSchema = z.object({
  body: createProductSchema.shape.body.partial(),
});

export const reorderProductsSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          id: z.string().uuid(),
          position: z.number().int(),
        }),
      )
      .min(1, 'At least one item is required'),
  }),
});

export type GetProductsQueryInput = z.infer<typeof getProductsQuerySchema>['query'];
export type CreateProductInput = z.infer<typeof createProductSchema>['body'];
export type UpdateProductInput = z.infer<typeof updateProductSchema>['body'];
