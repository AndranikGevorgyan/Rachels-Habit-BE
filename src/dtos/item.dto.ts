import { z } from 'zod';

export const itemPhotoSchema = z.object({
  url: z.string().min(1, 'Photo URL is required'),
  isPrimary: z.boolean().default(false),
});

export const createItemSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    merchandisingName: z.string().optional().nullable(),
    merchandiseWeight: z
      .union([z.string(), z.number()])
      .transform((v) => (v !== undefined && v !== null ? String(v) : v))
      .optional()
      .nullable(),
    merchandisingWeight: z
      .union([z.string(), z.number()])
      .transform((v) => (v !== undefined && v !== null ? String(v) : v))
      .optional()
      .nullable(),
    category: z.string().min(1, 'Category name is required'),
    subcategoryId: z.string().uuid('Invalid subcategory ID').optional(),
    description: z.string().optional(),
    photos: z.array(itemPhotoSchema).max(3, 'Cannot upload more than 3 photos').optional(),
    buyingUnit: z.string().optional(),
    buyingPrice: z.number().int().optional(),
    contents: z.number().int().default(1),
    singleItemUnit: z.string().optional(),
    distributorId: z.string().uuid('Distributor is required'),
    sourceId: z.string().uuid().optional(),
    preOrderInformation: z.string().optional().nullable(),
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
    category: z.string().optional(),
    subcategoryId: z.string().optional(),
    export: z.enum(['csv']).optional(),
  }),
});

export interface GetItemsQueryInput {
  distributorId?: string;
  category?: string;
  subcategoryId?: string;
}
