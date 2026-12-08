import { z } from 'zod';
import { normalizeWeekdayName } from '../helpers/order.helper';

const CANONICAL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const VALID_MODES = [
  'repeatable',
  'trigger',
  'weekly',
  'recurring',
  'one_time',
  'one-time',
  'once',
  'scheduled',
  'datetime',
] as const;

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
    const weekday = normalizeWeekdayName(trimmed);
    if (weekday) return weekday;
    const parsed = Number(trimmed);
    return isNaN(parsed) ? trimmed : Math.max(0, Math.floor(parsed));
  });

const dayOfWeekField = z
  .union([z.string(), z.number()])
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null || val === '' || val === 'Select') return undefined;
    if (typeof val === 'number') {
      return CANONICAL_WEEKDAYS[Math.abs(Math.floor(val)) % 7];
    }
    const trimmed = String(val).trim();
    return normalizeWeekdayName(trimmed) || trimmed;
  });

const modeField = z
  .string()
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null || val.trim() === '') return undefined;
    return val.trim().toLowerCase();
  })
  .refine((val) => val === undefined || (VALID_MODES as readonly string[]).includes(val), {
    message: `mode must be one of: ${VALID_MODES.join(', ')}`,
  });

const optionalIconUrl = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z.string().url('Invalid icon URL').optional().nullable(),
);

const optionalTimingCreate = z.preprocess(
  (val) => (val === undefined || val === null || val === '' ? 'after' : val),
  z.enum(['before', 'after']).default('after'),
);

const optionalTimingUpdate = z.preprocess(
  (val) => (val === undefined || val === null || val === '' ? undefined : val),
  z.enum(['before', 'after']).optional(),
);

const optionalScheduleDelayCreate = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return 0;
  const n = Number(val);
  return isNaN(n) ? val : Math.floor(n);
}, z.number().int().min(0, 'Schedule delay must be positive').optional().default(0));

const optionalScheduleDelayUpdate = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return isNaN(n) ? val : Math.floor(n);
}, z.number().int().min(0).optional());

const optionalScheduleUnitCreate = z.preprocess(
  (val) => (val === undefined || val === null || val === '' ? 'minutes' : val),
  z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).default('minutes'),
);

const optionalScheduleUnitUpdate = z.preprocess(
  (val) => (val === undefined || val === null || val === '' ? undefined : val),
  z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).optional(),
);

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
      timing: optionalTimingCreate,
      scheduleDelay: optionalScheduleDelayCreate,
      scheduleUnit: optionalScheduleUnitCreate,
      day: dayField,
      days: numericField,
      hours: numericField,
      min: numericField,
      minutes: numericField,
      dayOfWeek: dayOfWeekField,
      type: z.string().optional().nullable(),
      schedule: z.string().optional().nullable(),
      frequency: z.string().optional().nullable(),
      recurrence: z.string().optional().nullable(),
      scheduledFor: z.union([z.string(), z.date(), z.number()]).optional().nullable(),
      date: z.string().optional().nullable(),
      time: z.string().optional().nullable(),
      isRepeatable: z.boolean().optional().nullable(),
      isRecurring: z.boolean().optional().nullable(),
      mode: modeField,
      iconUrl: optionalIconUrl,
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
          data.isRecurring === false ||
          data.mode === 'one_time' ||
          data.mode === 'one-time' ||
          data.mode === 'once' ||
          data.mode === 'scheduled' ||
          data.mode === 'datetime' ||
          (typeof data.schedule === 'string' && /one[\s_-]*time|once|single/i.test(data.schedule));
        const isWeeklySchedule =
          Boolean(normalizeWeekdayName(data.dayOfWeek)) ||
          Boolean(normalizeWeekdayName(data.day)) ||
          (typeof data.schedule === 'string' && /recur|week|repeat/i.test(data.schedule)) ||
          (typeof data.frequency === 'string' && /recur|week/i.test(data.frequency)) ||
          (typeof data.recurrence === 'string' && /recur|week/i.test(data.recurrence)) ||
          data.mode === 'weekly' ||
          data.mode === 'recurring' ||
          data.isRecurring === true ||
          (typeof data.type === 'string' && data.type.trim().toLowerCase() === 'schedule');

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
    timing: optionalTimingUpdate,
    scheduleDelay: optionalScheduleDelayUpdate,
    scheduleUnit: optionalScheduleUnitUpdate,
    day: dayField,
    days: numericField,
    hours: numericField,
    min: numericField,
    minutes: numericField,
    dayOfWeek: dayOfWeekField,
    type: z.string().optional().nullable(),
    schedule: z.string().optional().nullable(),
    frequency: z.string().optional().nullable(),
    recurrence: z.string().optional().nullable(),
    scheduledFor: z.union([z.string(), z.date(), z.number()]).optional().nullable(),
    date: z.string().optional().nullable(),
    time: z.string().optional().nullable(),
    isRepeatable: z.boolean().optional().nullable(),
    isRecurring: z.boolean().optional().nullable(),
    mode: modeField,
    iconUrl: optionalIconUrl,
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
      iconUrl: optionalIconUrl,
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
