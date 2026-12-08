import { Router, Request, Response, NextFunction, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { authService } from '../container';
import { AuthController } from '../controllers/auth.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  registerSchema,
  loginSchema,
  socialLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  sendSignupVerificationSchema,
  verifyAuthCodeSchema,
  changePasswordSchema,
  refreshTokenSchema,
} from '../dtos/auth.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Wire dependencies
const authController = new AuthController(authService);

import { redisClient } from '../db/redis';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env';

// Stricter rate limiter for sensitive auth endpoints (brute-force protection)
let authRateLimiter: RequestHandler | null = null;

const getAuthLimiter = (): RequestHandler => {
  if (!authRateLimiter) {
    authRateLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 100, // 100 attempts per window for easier testing
      message: { status: 'error', message: 'Too many attempts. Please try again later.' },
      standardHeaders: true,
      legacyHeaders: false,
      passOnStoreError: true,
      validate: { creationStack: false },
      store: new RedisStore({
        prefix: 'rl:auth:',
        sendCommand: (...args: string[]) => redisClient.sendCommand(args),
      }),
    });
  }
  return authRateLimiter;
};

export const authLimiter: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  if (env.NODE_ENV === 'development') {
    return next();
  }
  return getAuthLimiter()(req, res, next);
};

router.post(
  '/send-signup-verification',
  authLimiter,
  validate(sendSignupVerificationSchema),
  catchAsync(authController.sendSignupVerification),
);
router.post(
  '/verify-auth-code',
  authLimiter,
  validate(verifyAuthCodeSchema),
  catchAsync(authController.verifyAuthCode),
);
router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  catchAsync(authController.register),
);
router.post('/login', authLimiter, validate(loginSchema), catchAsync(authController.login));
router.post(
  '/social-login',
  authLimiter,
  validate(socialLoginSchema),
  catchAsync(authController.socialLogin),
);
router.post(
  '/refresh',
  authLimiter,
  validate(refreshTokenSchema),
  catchAsync(authController.refreshToken),
);
router.post('/logout', authenticate, catchAsync(authController.logout));
router.post(
  '/forgot-password',
  authLimiter,
  validate(forgotPasswordSchema),
  catchAsync(authController.forgotPassword),
);
router.post(
  '/reset-password',
  authLimiter,
  validate(resetPasswordSchema),
  catchAsync(authController.resetPassword),
);
router.post(
  '/change-password',
  authenticate,
  authLimiter,
  validate(changePasswordSchema),
  catchAsync(authController.changePassword),
);

export default router;
