import { z } from 'zod';

export const createSourceSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    distributorId: z.string().uuid('Valid distributor is required'),
    address: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    logoUrl: z.string().optional(),
    description: z.string().optional(),
  }),
});

export const updateSourceSchema = z.object({
  body: createSourceSchema.shape.body.partial(),
});

export type CreateSourceInput = z.infer<typeof createSourceSchema>['body'];
export type UpdateSourceInput = z.infer<typeof updateSourceSchema>['body'];

export interface GetSourcesQueryInput {
  search?: string;
  sourceCode?: string;
  distributorId?: string;
}

export const getSourcesQuerySchema = z.object({
  query: z.object({
    search: z.string().optional(),
    sourceCode: z.string().optional(),
    distributorId: z.string().optional(),
    export: z.enum(['csv']).optional(),
  }),
});
