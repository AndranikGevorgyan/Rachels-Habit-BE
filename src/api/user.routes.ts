import { Router } from 'express';
import { userService } from '../container';
import { UserController } from '../controllers/user.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
  updatePushTokenSchema,
  adminAddUserSchema,
  updateMeSchema,
} from '../dtos/user.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const userController = new UserController(userService);

// Authenticated user routes (any role)
router.use(authenticate);
router.get('/me', catchAsync(userController.getMe));
router.get('/me/delivery-milestone', catchAsync(userController.getDeliveryMilestone));

router.patch(
  '/me/push-token',
  validate(updatePushTokenSchema),
  catchAsync(userController.updatePushToken),
);

router.patch('/me', validate(updateMeSchema), catchAsync(userController.updateMe));

import { paymentMethodController } from '../container';

router.post('/me/payment-methods/setup-intent', catchAsync(paymentMethodController.setupIntent));
router.get('/me/payment-methods', catchAsync(paymentMethodController.listMethods));
router.patch('/me/payment-methods/:id/default', catchAsync(paymentMethodController.setDefault));
router.delete('/me/payment-methods/:id', catchAsync(paymentMethodController.deleteMethod));

// Endpoint for admins (or designated roles) to add users without passwords
router.post(
  '/admin-add',
  requirePermission('add:users'),
  validate(adminAddUserSchema),
  catchAsync(userController.adminAddUser),
);

// All other user routes are restricted to Admins
router.use(requirePermission('manage:users'));

router.get('/', validate(getUsersQuerySchema), catchAsync(userController.getUsers));
router.post('/', validate(createUserSchema), catchAsync(userController.createUser));
router.get('/:id', catchAsync(userController.getUserById));
router.patch('/:id', validate(updateUserSchema), catchAsync(userController.updateUser));
router.delete('/:id', catchAsync(userController.deleteUser));

// Role-based User Routes (Distributors, Sources, etc.)
router.get(
  '/role/:roleName',
  validate(getUsersQuerySchema),
  catchAsync(userController.getUsersByRole),
);
router.post(
  '/role/:roleName',
  validate(createUserSchema),
  catchAsync(userController.createUserByRole),
);
router.get('/role/:roleName/:id', catchAsync(userController.getUserByIdAndRole));
router.patch(
  '/role/:roleName/:id',
  validate(updateUserSchema),
  catchAsync(userController.updateUserByRole),
);
router.delete('/role/:roleName/:id', catchAsync(userController.deleteUserByRole));

export default router;
