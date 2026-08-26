import { Router } from 'express';
import { UserRepository } from '../repositories/user.repository';
import { UserService } from '../services/user.service';
import { UserController } from '../controllers/user.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
  updatePushTokenSchema,
} from '../dtos/user.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const userRepository = new UserRepository();
const userService = new UserService(userRepository);
const userController = new UserController(userService);

// Authenticated user routes (any role)
router.use(authenticate);
router.patch(
  '/me/push-token',
  validate(updatePushTokenSchema),
  catchAsync(userController.updatePushToken as any),
);

// All other user routes are restricted to Admins
router.use(requirePermission('manage:users'));

router.get('/', validate(getUsersQuerySchema), catchAsync(userController.getUsers as any));
router.post('/', validate(createUserSchema), catchAsync(userController.createUser as any));
router.get('/:id', catchAsync(userController.getUserById as any));
router.patch('/:id', validate(updateUserSchema), catchAsync(userController.updateUser as any));

export default router;
