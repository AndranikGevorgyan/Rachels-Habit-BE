import { Router } from 'express';
import { ScheduledNotificationController } from '../controllers/scheduled_notification.controller';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { catchAsync } from '../middlewares/async.middleware';
import { scheduledNotificationService } from '../container';
import { validate } from '../middlewares/validation.middleware';
import { createScheduledNotificationSchema } from '../dtos/scheduled_notification.dto';

const router = Router();
const controller = new ScheduledNotificationController(scheduledNotificationService);

router.use(authenticate);
router.use(requirePermission('manage:notifications'));

router.get('/', catchAsync(controller.getAll));
router.post('/', validate(createScheduledNotificationSchema), catchAsync(controller.create));
router.delete('/:id', catchAsync(controller.delete));

export default router;
