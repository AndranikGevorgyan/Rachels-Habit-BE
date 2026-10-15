import { z } from 'zod';

export const createSubcategorySchema = z.object({
  body: z.object({
    name: z
      .string()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name must be at most 100 characters'),
    categoryId: z.string().uuid('Invalid category ID'),
    position: z.number().int().optional(),
  }),
});

export const updateSubcategorySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid subcategory ID'),
  }),
  body: z.object({
    name: z
      .string()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name must be at most 100 characters')
      .optional(),
    categoryId: z.string().uuid('Invalid category ID').optional(),
    position: z.number().int().optional(),
  }),
});

export type CreateSubcategoryDto = z.infer<typeof createSubcategorySchema>['body'];
export type UpdateSubcategoryDto = z.infer<typeof updateSubcategorySchema>['body'];

export const reorderSubcategoriesSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          id: z.string().uuid('Invalid subcategory ID'),
          position: z.number().int(),
        }),
      )
      .min(1, 'At least one item is required'),
  }),
});

export type ReorderSubcategoriesInput = z.infer<typeof reorderSubcategoriesSchema>['body'];
