import { z } from 'zod';

export const getUsersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    role: z.enum(['customer', 'admin', 'warehouse', 'driver']).optional(),
    isBlocked: z.coerce.boolean().optional(),
    status: z.string().optional(),
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.enum(['customer', 'admin', 'warehouse', 'driver']).default('customer'),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    role: z.enum(['customer', 'admin', 'warehouse', 'driver']).optional(),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),
    isBlocked: z.boolean().optional(),
  }),
});

export type GetUsersQueryInput = z.infer<typeof getUsersQuerySchema>['query'];
export type CreateUserInput = z.infer<typeof createUserSchema>['body'];
export type UpdateUserInput = z.infer<typeof updateUserSchema>['body'];
