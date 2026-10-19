import { z } from 'zod';

export const getRolesQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    search: z.string().optional(),
    roleId: z.string().uuid().optional(),
    roleCode: z.string().optional(),
    includeCustomer: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional(),
  }),
});

export const createRoleSchema = z.object({
  body: z.object({
    roleCode: z.string().optional(),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    description: z.string().optional(),
    permissions: z.array(z.string()).default([]),
  }),
});

export const updateRoleSchema = z.object({
  body: z.object({
    roleCode: z.string().optional(),
    name: z.string().min(2).optional(),
    description: z.string().optional(),
    permissions: z.array(z.string()).optional(),
  }),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>['body'];
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>['body'];
