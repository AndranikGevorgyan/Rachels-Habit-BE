import { Router } from 'express';
import { userNotificationController } from '../container';
import { validate } from '../middlewares/validation.middleware';
import { getUserNotificationsQuerySchema } from '../dtos/user_notification.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// All routes require authentication
router.use(authenticate);

router.get(
  '/',
  validate(getUserNotificationsQuerySchema),
  catchAsync(userNotificationController.getUserNotifications),
);

router.post('/mark-all-read', catchAsync(userNotificationController.markAllAsRead));

router.patch('/:id/read', catchAsync(userNotificationController.markAsRead));

export default router;
