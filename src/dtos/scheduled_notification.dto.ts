import { z } from 'zod';

export const createScheduledNotificationSchema = z.object({
  body: z.object({
    title: z.string().min(1, 'Title is required').max(255),
    body: z.string().min(1, 'Body is required'),
    scheduledFor: z.string().datetime('Must be a valid ISO datetime'),
    data: z.record(z.unknown()).optional(),
  }),
});

export type CreateScheduledNotificationInput = z.infer<
  typeof createScheduledNotificationSchema
>['body'];
