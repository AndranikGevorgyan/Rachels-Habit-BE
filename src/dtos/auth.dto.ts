import { z } from 'zod';

export const registerSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    firstName: z.string().min(1, 'First name is required'),
    lastName: z.string().min(1, 'Last name is required'),
    phoneNumber: z.string().min(1, 'Phone number is required'),
    address: z.string().min(1, 'Address is required'),
    aptUnit: z.string().optional(),
    city: z.string().min(1, 'City is required'),
    state: z.string().min(1, 'State is required'),
    zipCode: z.string().min(1, 'ZIP Code is required'),
    heardFrom: z.string().optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    password: z.string().min(1, 'Password is required'),
    restore: z.boolean().optional(),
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
    idToken: z.string().min(1, 'ID Token is required'),
    restore: z.boolean().optional(),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters long'),
  }),
});

export const sendSignupVerificationSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
  }),
});

export const verifyAuthCodeSchema = z.object({
  body: z.object({
    email: z.string().email('Please provide a valid email address'),
    code: z.string().length(5, 'Verification code must be exactly 5 digits'),
    type: z.enum(['signup', 'reset_password']),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters long'),
  }),
});

export const refreshTokenSchema = z.object({
  body: z
    .object({
      refreshToken: z.string().min(1).optional(),
      refresh_token: z.string().min(1).optional(),
    })
    .optional()
    .default({}),
});

export type RegisterInput = z.infer<typeof registerSchema>['body'];
export type LoginInput = z.infer<typeof loginSchema>['body'];
export type SocialLoginInput = z.infer<typeof socialLoginSchema>['body'];
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>['body'];
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>['body'];
export type SendSignupVerificationInput = z.infer<typeof sendSignupVerificationSchema>['body'];
export type VerifyAuthCodeInput = z.infer<typeof verifyAuthCodeSchema>['body'];
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>['body'];
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>['body'];
