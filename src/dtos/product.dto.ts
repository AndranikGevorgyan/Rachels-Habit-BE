import { z } from 'zod';

export const getProductsQuerySchema = z.object({
  query: z.object({
    category: z.string().optional(),
    type: z.string().optional(),
    search: z.string().optional(),
  }),
});

export const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    categoryNames: z.array(z.string()).min(1, 'At least one category is required'),
    type: z.string().min(1, 'Type is required'),
    price: z.number().int().nonnegative('Price must be a positive integer in cents'),
    description: z.string().optional(),
    imageUrl: z.string().url('Image URL must be a valid URL').optional(),
    inventoryType: z.enum(['count', 'weight']).default('count'),
    stock: z.number().nonnegative('Stock must be a non-negative number').optional(),
    inStock: z.boolean().optional(),
  }),
});

export type GetProductsQueryInput = z.infer<typeof getProductsQuerySchema>['query'];
export type CreateProductInput = z.infer<typeof createProductSchema>['body'];
