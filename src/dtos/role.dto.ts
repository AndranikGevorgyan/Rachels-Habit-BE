import { z } from 'zod';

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
