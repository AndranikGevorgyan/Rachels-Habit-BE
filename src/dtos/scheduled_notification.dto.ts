import { z } from 'zod';

export const createScheduledNotificationSchema = z.object({
  body: z
    .object({
      title: z.string().min(1, 'Title or header is required').max(255).optional(),
      header: z.string().min(1, 'Title or header is required').max(255).optional(),
      body: z.string().min(1, 'Body, description, or subtext is required').optional(),
      description: z.string().min(1, 'Body, description, or subtext is required').optional(),
      subtext: z.string().min(1, 'Body, description, or subtext is required').optional(),
      scheduledFor: z
        .union([z.string().min(1), z.date(), z.number()])
        .refine((val) => !isNaN(new Date(val).getTime()), {
          message:
            'scheduledFor must be a valid date or datetime string (e.g. ISO 8601 or YYYY-MM-DDTHH:mm:ss)',
        }),
      iconUrl: z.string().url('Invalid icon URL').optional().nullable(),
      category: z
        .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
        .optional()
        .nullable(),
      targetRole: z.enum(['customer', 'distributor', 'all']).optional(),
      data: z.record(z.unknown()).optional(),
    })
    .refine((data) => data.title || data.header, {
      message: 'Title or header is required',
      path: ['title'],
    })
    .refine((data) => data.body || data.description || data.subtext, {
      message: 'Body, description, or subtext is required',
      path: ['body'],
    }),
});

export const updateScheduledNotificationSchema = z.object({
  body: z.object({
    title: z.string().min(1).max(255).optional(),
    header: z.string().min(1).max(255).optional(),
    body: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    subtext: z.string().min(1).optional(),
    scheduledFor: z
      .union([z.string().min(1), z.date(), z.number()])
      .refine((val) => !isNaN(new Date(val).getTime()), {
        message: 'scheduledFor must be a valid date or datetime string',
      })
      .optional(),
    iconUrl: z.string().url('Invalid icon URL').optional().nullable(),
    category: z
      .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
      .optional()
      .nullable(),
    targetRole: z.enum(['customer', 'distributor', 'all']).optional(),
    data: z.record(z.unknown()).optional(),
  }),
});

export type CreateScheduledNotificationInput = z.infer<
  typeof createScheduledNotificationSchema
>['body'];
export type UpdateScheduledNotificationInput = z.infer<
  typeof updateScheduledNotificationSchema
>['body'];
