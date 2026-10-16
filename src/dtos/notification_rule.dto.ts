import { z } from 'zod';

export const CreateNotificationRuleSchema = z.object({
  body: z
    .object({
      title: z.string().min(1, 'Title is required').max(255),
      subtext: z.string().min(1, 'Subtext is required'),
      trigger: z.string().max(255).optional().nullable(),
      action: z.string().max(255).optional().nullable(),
      httpMethod: z.string().max(10).optional().nullable(),
      timing: z.enum(['before', 'after']).default('after'),
      scheduleDelay: z.number().int().min(0, 'Schedule delay must be positive'),
      scheduleUnit: z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).default('minutes'),
      iconUrl: z.string().url('Invalid icon URL').optional().nullable(),
      targetStatus: z.string().max(50).optional().nullable(),
      category: z
        .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
        .optional()
        .nullable(),
      notificationCode: z.string().max(50).optional().nullable(),
    })
    .refine((data) => data.trigger || data.action, {
      message: 'Either trigger (e.g. "Order Creation") or action (endpoint) must be provided',
      path: ['trigger'],
    }),
});

export const UpdateNotificationRuleSchema = z.object({
  body: z.object({
    title: z.string().min(1).max(255).optional(),
    subtext: z.string().min(1).optional(),
    trigger: z.string().max(255).optional().nullable(),
    action: z.string().max(255).optional().nullable(),
    httpMethod: z.string().max(10).optional().nullable(),
    timing: z.enum(['before', 'after']).optional(),
    scheduleDelay: z.number().int().min(0).optional(),
    scheduleUnit: z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).optional(),
    iconUrl: z.string().url().optional().nullable(),
    targetStatus: z.string().max(50).optional().nullable(),
    category: z
      .enum(['orderUpdates', 'deliveryReminders', 'subscriptionAlerts', 'promotions', 'system'])
      .optional()
      .nullable(),
    notificationCode: z.string().max(50).optional().nullable(),
  }),
});

export type CreateNotificationRuleInput = z.infer<typeof CreateNotificationRuleSchema>['body'];
export type UpdateNotificationRuleInput = z.infer<typeof UpdateNotificationRuleSchema>['body'];
