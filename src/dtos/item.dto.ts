import { z } from 'zod';

export const createItemSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    categoryId: z.string().uuid('Category is required'),
    subCategory: z.string().optional(),
    description: z.string().optional(),
    photos: z.array(z.string()).optional(),
    buyingUnit: z.string().optional(),
    buyingPrice: z.number().int().optional(),
    contents: z.number().int().default(1),
    singleItemUnit: z.string().optional(),
    distributorId: z.string().uuid('Distributor is required'),
    sourceId: z.string().uuid().optional(),
  }),
});

export const updateItemSchema = z.object({
  body: createItemSchema.shape.body.partial(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>['body'];
export type UpdateItemInput = z.infer<typeof updateItemSchema>['body'];

export const getItemsQuerySchema = z.object({
  query: z.object({
    distributorId: z.string().optional(),
    categoryId: z.string().optional(),
  }),
});

export interface GetItemsQueryInput {
  distributorId?: string;
  categoryId?: string;
}
