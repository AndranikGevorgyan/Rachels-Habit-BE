import { z } from 'zod';

const numericField = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null || val === '' || val === 'Select') return undefined;
    const parsed = Number(val);
    return isNaN(parsed) ? undefined : Math.max(0, Math.floor(parsed));
  });

export const CreateNotificationRuleSchema = z.object({
  body: z
    .object({
      title: z.string().min(1, 'Title is required').max(255).optional(),
      header: z.string().min(1, 'Header is required').max(255).optional(),
      subtext: z.string().min(1, 'Subtext is required').optional(),
      description: z.string().min(1, 'Description is required').optional(),
      body: z.string().min(1, 'Body is required').optional(),
      trigger: z.string().max(255).optional().nullable(),
      action: z.string().max(255).optional().nullable(),
      httpMethod: z.string().max(10).optional().nullable(),
      timing: z.enum(['before', 'after']).default('after'),
      scheduleDelay: z
        .number()
        .int()
        .min(0, 'Schedule delay must be positive')
        .optional()
        .default(0),
      scheduleUnit: z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).default('minutes'),
      day: numericField,
      days: numericField,
      hours: numericField,
      min: numericField,
      minutes: numericField,
      scheduledFor: z.union([z.string(), z.date(), z.number()]).optional().nullable(),
      date: z.string().optional().nullable(),
      time: z.string().optional().nullable(),
      isRepeatable: z.boolean().optional(),
      mode: z
        .enum(['repeatable', 'trigger', 'weekly', 'one_time', 'scheduled', 'datetime'])
        .optional()
        .nullable(),
      iconUrl: z.string().url('Invalid icon URL').optional().nullable(),
      targetStatus: z.string().max(50).optional().nullable(),
      category: z
        .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
        .optional()
        .nullable(),
      notificationCode: z.string().max(50).optional().nullable(),
    })
    .refine((data) => Boolean(data.title || data.header), {
      message: 'Title or header is required',
      path: ['title'],
    })
    .refine((data) => Boolean(data.subtext || data.description || data.body), {
      message: 'Subtext, description, or body is required',
      path: ['subtext'],
    })
    .refine(
      (data) =>
        Boolean(
          data.trigger ||
          data.action ||
          data.scheduledFor ||
          data.date ||
          data.isRepeatable === false ||
          data.mode === 'one_time' ||
          data.mode === 'scheduled' ||
          data.mode === 'datetime',
        ),
      {
        message:
          'Either a trigger (for weekly/repeatable notifications) or a scheduledFor date/time (for one-time notifications) must be provided',
        path: ['trigger'],
      },
    ),
});

export const UpdateNotificationRuleSchema = z.object({
  body: z.object({
    title: z.string().min(1).max(255).optional(),
    header: z.string().min(1).max(255).optional(),
    subtext: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    body: z.string().min(1).optional(),
    trigger: z.string().max(255).optional().nullable(),
    action: z.string().max(255).optional().nullable(),
    httpMethod: z.string().max(10).optional().nullable(),
    timing: z.enum(['before', 'after']).optional(),
    scheduleDelay: z.number().int().min(0).optional(),
    scheduleUnit: z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).optional(),
    day: numericField,
    days: numericField,
    hours: numericField,
    min: numericField,
    minutes: numericField,
    scheduledFor: z.union([z.string(), z.date(), z.number()]).optional().nullable(),
    date: z.string().optional().nullable(),
    time: z.string().optional().nullable(),
    isRepeatable: z.boolean().optional(),
    mode: z
      .enum(['repeatable', 'trigger', 'weekly', 'one_time', 'scheduled', 'datetime'])
      .optional()
      .nullable(),
    iconUrl: z.string().url().optional().nullable(),
    targetStatus: z.string().max(50).optional().nullable(),
    category: z
      .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
      .optional()
      .nullable(),
    notificationCode: z.string().max(50).optional().nullable(),
  }),
});

export const CreateOneTimeNotificationSchema = z.object({
  body: z
    .object({
      title: z.string().min(1, 'Title is required').max(255).optional(),
      header: z.string().min(1, 'Header is required').max(255).optional(),
      subtext: z.string().min(1, 'Subtext is required').optional(),
      description: z.string().min(1, 'Description is required').optional(),
      body: z.string().min(1, 'Body is required').optional(),
      scheduledFor: z.union([z.string(), z.date(), z.number()]).optional().nullable(),
      date: z.string().optional().nullable(),
      time: z.string().optional().nullable(),
      iconUrl: z.string().url('Invalid icon URL').optional().nullable(),
      category: z
        .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
        .optional()
        .nullable(),
      notificationCode: z.string().max(50).optional().nullable(),
    })
    .refine((data) => Boolean(data.title || data.header), {
      message: 'Title or header is required',
      path: ['title'],
    })
    .refine((data) => Boolean(data.subtext || data.description || data.body), {
      message: 'Subtext, description, or body is required',
      path: ['subtext'],
    })
    .refine((data) => Boolean(data.scheduledFor || data.date), {
      message: 'Either scheduledFor (ISO datetime) or date (YYYY-MM-DD) is required',
      path: ['scheduledFor'],
    }),
});

export type CreateNotificationRuleInput = z.infer<typeof CreateNotificationRuleSchema>['body'];
export type CreateOneTimeNotificationInput = z.infer<
  typeof CreateOneTimeNotificationSchema
>['body'];
export type UpdateNotificationRuleInput = z.infer<typeof UpdateNotificationRuleSchema>['body'];
