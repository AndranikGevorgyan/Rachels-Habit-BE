import { z } from 'zod';

export const listZipCodesQuerySchema = z.object({
  query: z.object({
    search: z.string().optional(),
    zipCode: z.string().optional(),
  }),
});

export const createZipCodeSchema = z.object({
  body: z
    .object({
      zipCode: z.string().min(1, 'Zip code cannot be empty').optional(),
      code: z.string().min(1, 'Zip code cannot be empty').optional(),
      zipCodes: z.array(z.string().min(1, 'Zip code cannot be empty')).optional(),
      city: z.string().optional().nullable(),
      state: z.string().optional().nullable(),
    })
    .refine(
      (data) =>
        Boolean(
          (data.zipCode && data.zipCode.trim()) ||
          (data.code && data.code.trim()) ||
          (data.zipCodes && data.zipCodes.length > 0),
        ),
      {
        message: 'Provide at least one zipCode (or zipCodes array)',
        path: ['zipCode'],
      },
    ),
});

export const checkZipCodeBodySchema = z.object({
  body: z
    .object({
      zipCode: z.string().min(1, 'Zip code is required').optional(),
      code: z.string().min(1, 'Zip code is required').optional(),
    })
    .refine(
      (data) => Boolean((data.zipCode && data.zipCode.trim()) || (data.code && data.code.trim())),
      {
        message: 'zipCode is required',
        path: ['zipCode'],
      },
    ),
});

export type ListZipCodesQueryInput = z.infer<typeof listZipCodesQuerySchema>['query'];
export type CreateZipCodeInput = z.infer<typeof createZipCodeSchema>['body'];
export type CheckZipCodeBodyInput = z.infer<typeof checkZipCodeBodySchema>['body'];
