import { Router } from 'express';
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
} from '../dtos/auth.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Wire dependencies
const authController = new AuthController(authService);

import { redisClient } from '../db/redis';
import { RedisStore } from 'rate-limit-redis';

// Stricter rate limiter for sensitive auth endpoints (brute-force protection)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per window
  message: { status: 'error', message: 'Too many attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: (...args: string[]) => redisClient.sendCommand(args),
  }),
});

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
router.post('/register', validate(registerSchema), catchAsync(authController.register));
router.post('/login', authLimiter, validate(loginSchema), catchAsync(authController.login));
router.post('/social-login', validate(socialLoginSchema), catchAsync(authController.socialLogin));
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

export default router;

