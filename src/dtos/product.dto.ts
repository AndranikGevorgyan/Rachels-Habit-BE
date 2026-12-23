import { z } from 'zod';
import { PRODUCT_SALE_MODES, ProductSaleMode } from '../entities/product.entity';

const saleModeSchema = z
  .string()
  .optional()
  .transform((val): ProductSaleMode | undefined => {
    if (!val) return undefined;
    const norm = val
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    if (norm === 'on_sale' || norm === 'always' || norm === 'available' || norm === 'live') {
      return 'on_sale';
    }
    if (
      norm === 'off_sale' ||
      norm === 'disabled' ||
      norm === 'off' ||
      norm === 'remove_from_sale'
    ) {
      return 'off_sale';
    }
    if (
      norm === 'limit_to_inventory' ||
      norm === 'until_out_of_stock' ||
      norm === 'out_of_stock' ||
      norm === 'inventory_limit'
    ) {
      return 'limit_to_inventory';
    }
    if (norm === 'remove_from_orders' || norm === 'remove_orders') {
      return 'remove_from_orders';
    }
    return norm as ProductSaleMode;
  })
  .refine((val) => val === undefined || (PRODUCT_SALE_MODES as readonly string[]).includes(val), {
    message: `saleMode must be one of: ${PRODUCT_SALE_MODES.join(', ')}`,
  });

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
    saleMode: saleModeSchema,
    position: z.number().int().default(0),
    preOrderInformation: z.string().optional().nullable(),
  }),
});

export const updateProductSchema = z.object({
  body: z.object({
    itemId: z.string().uuid('Valid item ID is required').optional(),
    merchandisingName: z.string().min(1, 'Merchandising name is required').optional(),
    description: z.string().optional(),
    sellingPrice: z
      .number()
      .int()
      .nonnegative('Selling price must be a non-negative integer in cents')
      .optional(),
    marginSugPrice: z.number().int().optional(),
    finalMargin: z.string().optional(),
    isLive: z.boolean().optional(),
    saleMode: saleModeSchema,
    position: z.number().int().optional(),
    preOrderInformation: z.string().optional().nullable(),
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
