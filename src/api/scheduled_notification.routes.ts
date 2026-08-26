import { Router } from 'express';
import { ScheduledNotificationController } from '../controllers/scheduled_notification.controller';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { catchAsync } from '../middlewares/async.middleware';
import { scheduledNotificationService } from '../container';

const router = Router();
const controller = new ScheduledNotificationController(scheduledNotificationService);

router.use(authenticate);
router.use(requirePermission('manage:notifications'));

router.get('/', catchAsync(controller.getAll));
router.post('/', catchAsync(controller.create));

export default router;
