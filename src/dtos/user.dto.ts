import { z } from 'zod';

const optionalBooleanQuerySchema = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return val;
}, z.boolean().optional());

export const getUsersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(1000).default(100),
    role: z.string().optional(),
    roleId: z.string().uuid().optional(),
    isBlocked: optionalBooleanQuerySchema,
    status: z.string().optional(),
    search: z.string().optional(), // For searching by name, email, phone, or userCode
    userCode: z.string().optional(),
    customerCode: z.string().optional(),
    location: z.string().optional(), // For filtering by city or state
    distributorId: z.string().uuid().optional(), // For filtering sources by distributor
    export: z.enum(['csv']).optional(),
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.string().optional(),
    roleId: z.string().uuid().optional(),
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

    // Link to Distributor
    distributorId: z.string().uuid().optional(),
  }),
});

export const adminAddUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address').optional(),
    password: z.string().min(8, 'Password must be at least 8 characters long').optional(),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.string().optional(),
    roleId: z.string().uuid().optional(),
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

    // Link to Distributor
    distributorId: z.string().uuid().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address').optional(),
    password: z.string().min(8, 'Password must be at least 8 characters long').optional(),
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
    roleId: z.string().uuid().optional(),
    status: z.string().optional(),
    isSubscribed: z.boolean().optional(),
    isBlocked: z.boolean().optional(),
    distributorId: z.string().uuid().optional(),
  }),
});

export const updateMeSchema = z.object({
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
    isSubscribed: z.boolean().optional(),
  }),
});

export const updateMyPasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters long'),
  }),
});

export const updatePushTokenSchema = z.object({
  body: z.object({
    pushToken: z.string().min(1, 'Push token is required'),
  }),
});

export const deleteMeSchema = z.object({
  body: z.object({
    password: z.string().optional(),
  }),
});

export type GetUsersQueryInput = z.infer<typeof getUsersQuerySchema>['query'];
export type CreateUserInput = z.infer<typeof createUserSchema>['body'];
export type AdminAddUserInput = z.infer<typeof adminAddUserSchema>['body'];
export type UpdateUserInput = z.infer<typeof updateUserSchema>['body'];
export type UpdateMeInput = z.infer<typeof updateMeSchema>['body'];
export type UpdateMyPasswordInput = z.infer<typeof updateMyPasswordSchema>['body'];
export type UpdatePushTokenInput = z.infer<typeof updatePushTokenSchema>['body'];
export type DeleteMeInput = z.infer<typeof deleteMeSchema>['body'];

export const updateUserPermissionsSchema = z.object({
  body: z.object({
    permissions: z.array(z.string()).min(0),
  }),
});

export type UpdateUserPermissionsInput = z.infer<typeof updateUserPermissionsSchema>['body'];

export const updateNotificationPreferencesSchema = z.object({
  body: z.object({
    orderUpdates: z.boolean().optional(),
    deliveryReminders: z.boolean().optional(),
    subscriptionAlerts: z.boolean().optional(),
    promotions: z.boolean().optional(),
    pushEnabled: z.boolean().optional(),
  }),
});

export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>['body'];
