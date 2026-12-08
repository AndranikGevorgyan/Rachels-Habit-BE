import { z } from 'zod';
import { normalizeWeekdayName } from '../helpers/order.helper';

const optionalIconUrl = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z.string().url('Invalid icon URL').optional().nullable(),
);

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
        })
        .optional()
        .nullable(),
      date: z.string().optional().nullable(),
      time: z.string().optional().nullable(),
      day: z.union([z.string(), z.number()]).optional().nullable(),
      dayOfWeek: z.union([z.string(), z.number()]).optional().nullable(),
      schedule: z.string().optional().nullable(),
      mode: z.string().optional().nullable(),
      type: z.string().optional().nullable(),
      isRepeatable: z.boolean().optional().nullable(),
      isRecurring: z.boolean().optional().nullable(),
      iconUrl: optionalIconUrl,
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
    })
    .refine(
      (data) => {
        const hasDate = Boolean(data.scheduledFor || data.date);
        const isRecurring =
          data.isRepeatable === true ||
          data.isRecurring === true ||
          Boolean(normalizeWeekdayName(data.dayOfWeek)) ||
          Boolean(normalizeWeekdayName(data.day)) ||
          (typeof data.schedule === 'string' && /recur|week|repeat/i.test(data.schedule)) ||
          (typeof data.mode === 'string' && /recur|week/i.test(data.mode));
        return hasDate || isRecurring;
      },
      {
        message: 'Either scheduledFor/date or recurring schedule (day/time) is required',
        path: ['scheduledFor'],
      },
    ),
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
      .optional()
      .nullable(),
    date: z.string().optional().nullable(),
    time: z.string().optional().nullable(),
    day: z.union([z.string(), z.number()]).optional().nullable(),
    dayOfWeek: z.union([z.string(), z.number()]).optional().nullable(),
    schedule: z.string().optional().nullable(),
    mode: z.string().optional().nullable(),
    type: z.string().optional().nullable(),
    isRepeatable: z.boolean().optional().nullable(),
    isRecurring: z.boolean().optional().nullable(),
    iconUrl: optionalIconUrl,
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
