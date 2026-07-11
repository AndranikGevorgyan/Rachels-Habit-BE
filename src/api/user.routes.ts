import { Router } from 'express';
import { UserRepository } from '../repositories/user.repository';
import { UserService } from '../services/user.service';
import { UserController } from '../controllers/user.controller';
import { validate } from '../middlewares/validation.middleware';
import { getUsersQuerySchema, createUserSchema, updateUserSchema } from '../dtos/user.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, authorize } from '../middlewares/auth.middleware';

const router = Router();
const userRepository = new UserRepository();
const userService = new UserService(userRepository);
const userController = new UserController(userService);

// All user routes are restricted to Admins
router.use(authenticate, authorize('admin'));

router.get('/', validate(getUsersQuerySchema), catchAsync(userController.getUsers as any));
router.post('/', validate(createUserSchema), catchAsync(userController.createUser as any));
router.get('/:id', catchAsync(userController.getUserById as any));
router.patch('/:id', validate(updateUserSchema), catchAsync(userController.updateUser as any));

export default router;
