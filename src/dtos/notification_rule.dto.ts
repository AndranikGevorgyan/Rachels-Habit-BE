import { z } from 'zod';

export const CreateNotificationRuleSchema = z.object({
  body: z.object({
    title: z.string().min(1, 'Title is required').max(255),
    subtext: z.string().min(1, 'Subtext is required'),
    action: z.string().min(1, 'Action/Endpoint is required').max(255),
    httpMethod: z.string().min(1, 'HTTP method is required').max(10),
    scheduleDelay: z.number().int().min(0, 'Schedule delay must be positive'),
    scheduleUnit: z.enum(['seconds', 'minutes', 'hours', 'days', 'weeks']).default('minutes'),
    notificationCode: z.string().max(50).optional(),
  }),
});

export const UpdateNotificationRuleSchema = z.object({
  body: CreateNotificationRuleSchema.shape.body.partial(),
});

export type CreateNotificationRuleInput = z.infer<typeof CreateNotificationRuleSchema>['body'];
export type UpdateNotificationRuleInput = z.infer<typeof UpdateNotificationRuleSchema>['body'];
