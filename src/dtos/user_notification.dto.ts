import { z } from 'zod';

export const getUserNotificationsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(50),
    isRead: z
      .string()
      .transform((val) => val === 'true')
      .optional(),
  }),
});

export type GetUserNotificationsQueryInput = z.infer<
  typeof getUserNotificationsQuerySchema
>['query'];
