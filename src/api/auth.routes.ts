import { Router } from 'express';
import { UserRepository } from '../repositories/auth.repository';
import { AuthService } from '../services/auth.service';
import { AuthController } from '../controllers/auth.controller';
import { EmailService } from '../services/email.service';
import { validate } from '../middlewares/validation.middleware';
import {
  registerSchema,
  loginSchema,
  socialLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../dtos/auth.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Wire dependencies
const userRepository = new UserRepository();
const emailService = new EmailService();
const authService = new AuthService(userRepository, emailService);
const authController = new AuthController(authService);

router.post('/register', validate(registerSchema), catchAsync(authController.register));
router.post('/login', validate(loginSchema), catchAsync(authController.login));
router.post('/social-login', validate(socialLoginSchema), catchAsync(authController.socialLogin));
router.post('/logout', authenticate, catchAsync(authController.logout));
router.post(
  '/forgot-password',
  validate(forgotPasswordSchema),
  catchAsync(authController.forgotPassword),
);
router.post(
  '/reset-password',
  validate(resetPasswordSchema),
  catchAsync(authController.resetPassword),
);

export default router;
