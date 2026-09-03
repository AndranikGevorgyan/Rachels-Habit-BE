import { z } from 'zod';

export const CreateNotificationRuleSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  subtext: z.string().min(1, 'Subtext is required'),
  action: z.string().min(1, 'Action/Endpoint is required').max(255),
  httpMethod: z.string().min(1, 'HTTP method is required').max(10),
  scheduleDelay: z.number().int().min(0, 'Schedule delay must be positive'),
  scheduleUnit: z.enum(['minutes', 'hours', 'days', 'weeks']).default('minutes'),
});

export const UpdateNotificationRuleSchema = CreateNotificationRuleSchema.partial();

export type CreateNotificationRuleInput = z.infer<typeof CreateNotificationRuleSchema>;
export type UpdateNotificationRuleInput = z.infer<typeof UpdateNotificationRuleSchema>;
