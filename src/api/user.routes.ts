import { Router } from 'express';
import { userService, authService } from '../container';
import { UserController } from '../controllers/user.controller';
import { AuthController } from '../controllers/auth.controller';
import { validate } from '../middlewares/validation.middleware';
import { changePasswordSchema } from '../dtos/auth.dto';
import {
  getUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
  updatePushTokenSchema,
  adminAddUserSchema,
  updateMeSchema,
  deleteMeSchema,
  updateNotificationPreferencesSchema,
} from '../dtos/user.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const userController = new UserController(userService);
const authController = new AuthController(authService);

// Authenticated user routes (any role)
router.use(authenticate);
router.get('/me', catchAsync(userController.getMe));
router.get('/me/delivery-milestone', catchAsync(userController.getDeliveryMilestone));

router.get('/me/notification-settings', catchAsync(userController.getNotificationSettings));
router.patch(
  '/me/notification-settings',
  validate(updateNotificationPreferencesSchema),
  catchAsync(userController.updateNotificationSettings),
);

router.patch(
  '/me/push-token',
  validate(updatePushTokenSchema),
  catchAsync(userController.updatePushToken),
);

router.patch('/me', validate(updateMeSchema), catchAsync(userController.updateMe));
router.patch(
  '/me/password',
  validate(changePasswordSchema),
  catchAsync(authController.changePassword),
);
router.delete('/me', validate(deleteMeSchema), catchAsync(userController.deleteMe));

import { paymentMethodController } from '../container';

router.post('/me/payment-methods/setup-intent', catchAsync(paymentMethodController.setupIntent));
router.get('/me/payment-methods', catchAsync(paymentMethodController.listMethods));
router.patch('/me/payment-methods/:id/default', catchAsync(paymentMethodController.setDefault));
router.delete('/me/payment-methods/:id', catchAsync(paymentMethodController.deleteMethod));

// Endpoint for admins (or designated roles) to add users without passwords
router.post(
  '/admin-add',
  requirePermission('manage:users'),
  validate(adminAddUserSchema),
  catchAsync(userController.adminAddUser),
);

// All other user routes are restricted to Admins / authorized staff
router.get(
  '/',
  requirePermission('read:users'),
  validate(getUsersQuerySchema),
  catchAsync(userController.getUsers),
);
router.post(
  '/',
  requirePermission('manage:users'),
  validate(createUserSchema),
  catchAsync(userController.createUser),
);
router.get('/:id', requirePermission('read:users'), catchAsync(userController.getUserById));
router.patch(
  '/:id',
  requirePermission('manage:users'),
  validate(updateUserSchema),
  catchAsync(userController.updateUser),
);
router.delete('/:id', requirePermission('manage:users'), catchAsync(userController.deleteUser));

import { updateUserPermissionsSchema } from '../dtos/user.dto';
router.patch(
  '/:id/permissions',
  requirePermission('manage:users'),
  validate(updateUserPermissionsSchema),
  catchAsync(userController.updateUserPermissions),
);

// Role-based User Routes (Distributors, Sources, etc.)
router.get(
  '/role/:roleName',
  requirePermission('read:users'),
  validate(getUsersQuerySchema),
  catchAsync(userController.getUsersByRole),
);
router.post(
  '/role/:roleName',
  requirePermission('manage:users'),
  validate(createUserSchema),
  catchAsync(userController.createUserByRole),
);
router.get(
  '/role/:roleName/:id',
  requirePermission('read:users'),
  catchAsync(userController.getUserByIdAndRole),
);
router.patch(
  '/role/:roleName/:id',
  requirePermission('manage:users'),
  validate(updateUserSchema),
  catchAsync(userController.updateUserByRole),
);
router.delete(
  '/role/:roleName/:id',
  requirePermission('manage:users'),
  catchAsync(userController.deleteUserByRole),
);

export default router;
