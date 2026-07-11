import { z } from 'zod';

export const registerSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    name: z.string().min(2, 'Name must be at least 2 characters long'),
    role: z.enum(['admin', 'warehouse', 'driver'], {
      errorMap: () => ({ message: 'Role must be admin, warehouse, or driver' }),
    }),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export const socialLoginSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    name: z.string().min(1, 'Name is required'),
    provider: z.enum(['google', 'apple'], {
      errorMap: () => ({ message: 'Provider must be either google or apple' }),
    }),
    providerId: z.string().min(1, 'Provider ID is required'),
  }),
});

export type RegisterInput = z.infer<typeof registerSchema>['body'];
export type LoginInput = z.infer<typeof loginSchema>['body'];
export type SocialLoginInput = z.infer<typeof socialLoginSchema>['body'];
