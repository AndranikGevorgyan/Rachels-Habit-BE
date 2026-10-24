import { z } from 'zod';

export const createDistributorSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    address: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    paymentTerms: z.string().optional(),
    deliverySchedule: z.union([z.array(z.record(z.unknown())), z.record(z.unknown())]).optional(),
    contacts: z.array(z.record(z.unknown())).optional(),
    documents: z.array(z.record(z.unknown())).optional(),
    notes: z.string().optional(),
  }),
});

export const updateDistributorSchema = z.object({
  body: createDistributorSchema.shape.body.partial(),
});

export type CreateDistributorInput = z.infer<typeof createDistributorSchema>['body'];
export type UpdateDistributorInput = z.infer<typeof updateDistributorSchema>['body'];

export const getDistributorsQuerySchema = z.object({
  query: z.object({
    search: z.string().optional(),
    distributorCode: z.string().optional(),
    export: z.enum(['csv']).optional(),
  }),
});

export interface GetDistributorsQueryInput {
  search?: string;
  distributorCode?: string;
}
