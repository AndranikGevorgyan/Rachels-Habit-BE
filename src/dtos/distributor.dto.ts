import { z } from 'zod';

export const createDistributorSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Distributor name is required'),
    personName: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email('Invalid email format').optional().or(z.literal('')),
    address: z.string().optional(),
    deliverySchedule: z.union([z.array(z.record(z.unknown())), z.record(z.unknown())]).optional(),
    communicationChannel: z.enum(['quickbooks']).optional(),
  }),
});

export const updateDistributorSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid distributor ID'),
  }),
  body: createDistributorSchema.shape.body.partial(),
});
