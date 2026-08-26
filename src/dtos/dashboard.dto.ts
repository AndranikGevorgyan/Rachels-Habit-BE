/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from 'zod';

export const chartQuerySchema = z.object({
  query: z.object({
    interval: z.enum(['daily', 'monthly']).default('daily'),
  }),
});

export type ChartQueryInput = z.infer<typeof chartQuerySchema>['query'];
