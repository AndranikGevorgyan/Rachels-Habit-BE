import { z } from 'zod';

export const getUsersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    role: z.string().optional(),
    roleId: z.string().uuid().optional(),
    isBlocked: z.coerce.boolean().optional(),
    status: z.string().optional(),
    search: z.string().optional(), // For searching by name or company name
    location: z.string().optional(), // For filtering by city or state
    distributorId: z.string().uuid().optional(), // For filtering sources by distributor
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.string().default('distributor'),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),

    // Delivery Information Fields
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phoneNumber: z.string().optional(),
    address: z.string().optional(),
    aptUnit: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    heardFrom: z.string().optional(),

    // Distributor fields
    companyName: z.string().optional(),
    paymentTerms: z.string().optional(),
    deliverySchedule: z.record(z.unknown()).optional(),
    contacts: z.array(z.record(z.unknown())).optional(),
    documents: z.array(z.string()).optional(),
    notes: z.string().optional(),

    // Source fields
    logoUrl: z.string().optional(),
    description: z.string().optional(),
    distributorId: z.string().uuid().optional(),
  }),
});

export const adminAddUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address').optional(),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.string().min(1, 'Role is required'),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),
    isBlocked: z.boolean().optional(),

    // Delivery Information Fields
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phoneNumber: z.string().optional(),
    address: z.string().optional(),
    aptUnit: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    heardFrom: z.string().optional(),

    // Distributor fields
    companyName: z.string().optional(),
    paymentTerms: z.string().optional(),
    deliverySchedule: z.record(z.unknown()).optional(),
    contacts: z.array(z.record(z.unknown())).optional(),
    documents: z.array(z.string()).optional(),
    notes: z.string().optional(),

    // Source fields
    logoUrl: z.string().optional(),
    description: z.string().optional(),
    distributorId: z.string().uuid().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phoneNumber: z.string().optional(),
    address: z.string().optional(),
    aptUnit: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    heardFrom: z.string().optional(),
    role: z.string().optional(),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),
    isBlocked: z.boolean().optional(),

    // Distributor fields
    companyName: z.string().optional(),
    paymentTerms: z.string().optional(),
    deliverySchedule: z.record(z.unknown()).optional(),
    contacts: z.array(z.record(z.unknown())).optional(),
    documents: z.array(z.string()).optional(),
    notes: z.string().optional(),

    // Source fields
    logoUrl: z.string().optional(),
    description: z.string().optional(),
    distributorId: z.string().uuid().optional(),
  }),
});

export const updatePushTokenSchema = z.object({
  body: z.object({
    pushToken: z.string().min(1, 'Push token is required'),
  }),
});

export type GetUsersQueryInput = z.infer<typeof getUsersQuerySchema>['query'];
export type CreateUserInput = z.infer<typeof createUserSchema>['body'];
export type AdminAddUserInput = z.infer<typeof adminAddUserSchema>['body'];
export type UpdateUserInput = z.infer<typeof updateUserSchema>['body'];
export type UpdatePushTokenInput = z.infer<typeof updatePushTokenSchema>['body'];
