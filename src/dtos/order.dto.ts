import { z } from 'zod';

export const getOrdersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    category: z.string().optional(),
    status: z.enum(['pending', 'processing', 'dispatched', 'delivered', 'cancelled']).optional(),
  }),
});

export const createOrderSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Product ID must be a valid UUID'),
          quantity: z.number().int().positive('Quantity must be a positive integer'),
        }),
      )
      .min(1, 'Order must contain at least one item'),
  }),
});

export const updateOrderStatusSchema = z.object({
  body: z.object({
    status: z.enum(['pending', 'processing', 'dispatched', 'delivered', 'cancelled'], {
      errorMap: () => ({ message: 'Invalid order status' }),
    }),
  }),
});

export const assignOrderSchema = z.object({
  body: z.object({
    assignedStaffId: z.string().uuid('Staff ID must be a valid UUID'),
  }),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>['body'];
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>['body'];
export type AssignOrderInput = z.infer<typeof assignOrderSchema>['body'];
export type GetOrdersQueryInput = z.infer<typeof getOrdersQuerySchema>['query'];
