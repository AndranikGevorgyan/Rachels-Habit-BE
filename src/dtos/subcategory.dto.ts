import { z } from 'zod';

export const createSubcategorySchema = z.object({
  body: z.object({
    name: z
      .string()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name must be at most 100 characters'),
    categoryId: z.string().uuid('Invalid category ID'),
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
  }),
});

export type CreateSubcategoryDto = z.infer<typeof createSubcategorySchema>['body'];
export type UpdateSubcategoryDto = z.infer<typeof updateSubcategorySchema>['body'];
