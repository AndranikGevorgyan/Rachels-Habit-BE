import { z } from 'zod';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const numericField = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null || val === '' || val === 'Select') return undefined;
    const parsed = Number(val);
    return isNaN(parsed) ? undefined : Math.max(0, Math.floor(parsed));
  });

const dayField = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null || val === '' || val === 'Select') return undefined;
    if (typeof val === 'number') return Math.max(0, Math.floor(val));
    const trimmed = String(val).trim();
    if (WEEKDAYS.includes(trimmed.toLowerCase())) {
      return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
    }
    const parsed = Number(trimmed);
    return isNaN(parsed) ? trimmed : Math.max(0, Math.floor(parsed));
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
      day: dayField,
      days: numericField,
      hours: numericField,
      min: numericField,
      minutes: numericField,
      dayOfWeek: z.string().optional().nullable(),
      type: z.string().optional().nullable(),
      schedule: z.string().optional().nullable(),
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
      (data) => {
        const hasTriggerOrAction = Boolean(data.trigger || data.action);
        const hasOneTimeDate = Boolean(data.scheduledFor || data.date);
        const isOneTimeMode =
          data.isRepeatable === false ||
          data.mode === 'one_time' ||
          data.mode === 'scheduled' ||
          data.mode === 'datetime' ||
          (typeof data.schedule === 'string' && data.schedule.toLowerCase().includes('one'));
        const isWeeklySchedule =
          Boolean(data.dayOfWeek) ||
          (typeof data.day === 'string' && WEEKDAYS.includes(data.day.toLowerCase())) ||
          (typeof data.schedule === 'string' && data.schedule.toLowerCase().includes('recur')) ||
          data.mode === 'weekly' ||
          (typeof data.type === 'string' && data.type.toLowerCase() === 'schedule');

        return Boolean(hasTriggerOrAction || hasOneTimeDate || isOneTimeMode || isWeeklySchedule);
      },
      {
        message:
          'Either a trigger (for event rules), a weekly schedule (day & time), or a scheduledFor/date (for one-time notifications) must be provided',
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
    day: dayField,
    days: numericField,
    hours: numericField,
    min: numericField,
    minutes: numericField,
    dayOfWeek: z.string().optional().nullable(),
    type: z.string().optional().nullable(),
    schedule: z.string().optional().nullable(),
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
      type: z.string().optional().nullable(),
      schedule: z.string().optional().nullable(),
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
