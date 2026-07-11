import { Router } from 'express';
import { UserRepository } from '../repositories/auth.repository';
import { AuthService } from '../services/auth.service';
import { AuthController } from '../controllers/auth.controller';
import { validate } from '../middlewares/validation.middleware';
import { registerSchema, loginSchema, socialLoginSchema } from '../dtos/auth.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Wire dependencies
const userRepository = new UserRepository();
const authService = new AuthService(userRepository);
const authController = new AuthController(authService);

router.post('/register', validate(registerSchema), catchAsync(authController.register));
router.post('/login', validate(loginSchema), catchAsync(authController.login));
router.post('/social-login', validate(socialLoginSchema), catchAsync(authController.socialLogin));
router.post('/logout', authenticate, catchAsync(authController.logout));

export default router;
