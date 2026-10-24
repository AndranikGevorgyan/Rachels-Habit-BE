import { z } from 'zod';

export const getUserNotificationsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(50),
    isRead: z.preprocess((val) => {
      if (typeof val === 'boolean') return val;
      if (typeof val === 'string') {
        const normalized = val.trim().toLowerCase();
        if (normalized === 'true' || normalized === '1') return true;
        if (normalized === 'false' || normalized === '0') return false;
      }
      return val;
    }, z.boolean().optional()),
  }),
});

export type GetUserNotificationsQueryInput = z.infer<
  typeof getUserNotificationsQuerySchema
>['query'];
