import { z } from 'zod';

export const updateCoolerStatusSchema = z.object({
  body: z.object({
    status: z.enum(['IN_USE', 'READY_TO_PICK_UP', 'PICKED_UP']),
  }),
  params: z.object({
    id: z.string().uuid('Invalid cooler ID'),
  }),
});

export type UpdateCoolerStatusInput = z.infer<typeof updateCoolerStatusSchema>['body'];
export type UpdateCoolerStatusParams = z.infer<typeof updateCoolerStatusSchema>['params'];

export const createCoolerSchema = z.object({
  body: z.object({
    customerId: z.string().uuid('Invalid customer ID'),
    coolerCode: z.string().optional(),
  }),
});

export type CreateCoolerInput = z.infer<typeof createCoolerSchema>['body'];

export const listCoolersQuerySchema = z.object({
  query: z.object({
    status: z.enum(['IN_USE', 'READY_TO_PICK_UP', 'PICKED_UP']).optional(),
    customerId: z.string().uuid('Invalid customer ID').optional(),
  }),
});

export type ListCoolersQuery = z.infer<typeof listCoolersQuerySchema>['query'];
