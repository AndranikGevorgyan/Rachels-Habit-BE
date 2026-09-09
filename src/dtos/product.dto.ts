/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from 'zod';

export const getProductsQuerySchema = z.object({
  query: z.object({
    category: z.string().optional(),
    type: z.string().optional(),
    search: z.string().optional(),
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
    name: z.string().min(1, 'Name is required'),
    categoryNames: z.array(z.string()).min(1, 'At least one category is required'),
    type: z.string().min(1, 'Type is required'),
    description: z.string().optional(),
    imageUrl: z.string().url('Image URL must be a valid URL').optional(),
    inventoryType: z.enum(['count', 'weight']).default('count'),
    stock: z.number().nonnegative('Stock must be a non-negative number').optional(),
    inStock: z.boolean().optional(),

    // New fields
    distributorId: z.string().uuid().optional(),
    sourceId: z.string().uuid().optional(),
    subCategory: z.string().optional(),
    merchandisingName: z.string().optional(),
    images: z.array(z.string().url()).max(3, 'Maximum 3 photos allowed').optional(),
    buyingUnit: z.string().optional(),
    buyingPrice: z
      .number()
      .int()
      .nonnegative('Buying price must be a non-negative integer in cents'),
    contents: z.string().optional(),
    singleItemUnit: z.string().optional(),
    weightPerPieceOz: z.number().optional(),
    lbsPerCase: z.number().optional(),
    unitsPerCase: z.number().int().optional(),
    costPerUnit: z
      .number()
      .int()
      .nonnegative('Cost per unit must be a non-negative integer in cents')
      .optional(),
    marginSugPrice: z.number().int().optional(),
    sellingPrice: z
      .number()
      .int()
      .nonnegative('Selling price must be a non-negative integer in cents'),
    finalMargin: z.string().optional(),
    isLive: z.boolean().optional(),
  }),
});

export const updateProductSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required').optional(),
    categoryNames: z.array(z.string()).min(1, 'At least one category is required').optional(),
    type: z.string().min(1, 'Type is required').optional(),
    description: z.string().optional(),
    imageUrl: z.string().url('Image URL must be a valid URL').optional(),
    inventoryType: z.enum(['count', 'weight']).optional(),
    stock: z.number().nonnegative('Stock must be a non-negative number').optional(),
    inStock: z.boolean().optional(),

    // New fields
    distributorId: z.string().uuid().optional(),
    sourceId: z.string().uuid().optional(),
    subCategory: z.string().optional(),
    merchandisingName: z.string().optional(),
    images: z.array(z.string().url()).max(3, 'Maximum 3 photos allowed').optional(),
    buyingUnit: z.string().optional(),
    buyingPrice: z
      .number()
      .int()
      .nonnegative('Buying price must be a non-negative integer in cents')
      .optional(),
    contents: z.string().optional(),
    singleItemUnit: z.string().optional(),
    weightPerPieceOz: z.number().optional(),
    lbsPerCase: z.number().optional(),
    unitsPerCase: z.number().int().optional(),
    costPerUnit: z
      .number()
      .int()
      .nonnegative('Cost per unit must be a non-negative integer in cents')
      .optional(),
    marginSugPrice: z.number().int().optional(),
    sellingPrice: z
      .number()
      .int()
      .nonnegative('Selling price must be a non-negative integer in cents')
      .optional(),
    finalMargin: z.string().optional(),
    isLive: z.boolean().optional(),
  }),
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
