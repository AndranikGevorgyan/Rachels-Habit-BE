import { z } from 'zod';

export const itemPhotoSchema = z.object({
  url: z.string().min(1, 'Photo URL is required'),
  isPrimary: z.boolean().default(false),
});

const weightSchema = z
  .union([z.string(), z.number()])
  .transform((v) => {
    if (v === undefined || v === null) return null;
    const str = String(v).trim();
    return str.length > 0 ? str : null;
  })
  .optional()
  .nullable();

export const createItemSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    merchandisingName: z.string().optional().nullable(),
    merchandiseWeight: weightSchema,
    merchandisingWeight: weightSchema,
    merchandise_weight: weightSchema,
    merchandising_weight: weightSchema,
    merchendiseWeight: weightSchema,
    merchendiseweight: weightSchema,
    merchandiseweight: weightSchema,
    merchendisingWeight: weightSchema,
    merchendising_weight: weightSchema,
    weight: weightSchema,
    category: z.string().min(1, 'Category name is required'),
    subcategoryId: z.string().uuid('Invalid subcategory ID').optional().nullable(),
    description: z.string().optional().nullable(),
    photos: z.array(itemPhotoSchema).max(3, 'Cannot upload more than 3 photos').optional(),
    buyingUnit: z.string().optional().nullable(),
    buyingPrice: z.number().int().optional(),
    contents: z.number().int().default(1),
    singleItemUnit: z.string().optional().nullable(),
    totalCaseWeight: weightSchema,
    total_case_weight: weightSchema,
    caseWeight: weightSchema,
    case_weight: weightSchema,
    totalWeight: weightSchema,
    total_weight: weightSchema,
    distributorId: z.string().uuid('Distributor is required'),
    sourceId: z.string().uuid().optional().nullable(),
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
    search: z.string().optional(),
    itemCode: z.string().optional(),
    distributorCode: z.string().optional(),
    sourceCode: z.string().optional(),
    distributorId: z.string().optional(),
    sourceId: z.string().optional(),
    category: z.string().optional(),
    categoryId: z.string().optional(),
    subcategoryId: z.string().optional(),
    export: z.enum(['csv']).optional(),
  }),
});

export interface GetItemsQueryInput {
  search?: string;
  itemCode?: string;
  distributorCode?: string;
  sourceCode?: string;
  distributorId?: string;
  sourceId?: string;
  category?: string;
  categoryId?: string;
  subcategoryId?: string;
}
