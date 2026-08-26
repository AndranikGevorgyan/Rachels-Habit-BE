import { Router } from 'express';
import { ScheduledNotificationController } from '../controllers/scheduled_notification.controller';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const controller = new ScheduledNotificationController();

router.use(authenticate);
router.use(requirePermission('manage:notifications'));

router.get('/', controller.getAll);
router.post('/', controller.create);

export default router;
