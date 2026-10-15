import { z } from 'zod';

export const createCategorySchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Category name is required'),
    position: z.number().int().optional(),
  }),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>['body'];

export const updateCategorySchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Category name is required').optional(),
    position: z.number().int().optional(),
  }),
});

export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>['body'];

export const reorderCategoriesSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          id: z.string().uuid('Invalid category ID'),
          position: z.number().int(),
        }),
      )
      .min(1, 'At least one item is required'),
  }),
});

export type ReorderCategoriesInput = z.infer<typeof reorderCategoriesSchema>['body'];
