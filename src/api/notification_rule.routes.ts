import { Router } from 'express';
import { NotificationRuleController } from '../controllers/notification_rule.controller';
import { notificationRuleService } from '../container';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validation.middleware';
import {
  CreateNotificationRuleSchema,
  CreateOneTimeNotificationSchema,
  UpdateNotificationRuleSchema,
} from '../dtos/notification_rule.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const controller = new NotificationRuleController(notificationRuleService);

router.use(authenticate, requirePermission('manage:notifications'));

router.post('/', validate(CreateNotificationRuleSchema), catchAsync(controller.createRule));
router.post(
  '/one-time',
  validate(CreateOneTimeNotificationSchema),
  catchAsync(controller.createOneTimeRule),
);
router.get('/triggers', catchAsync(controller.getTriggers));
router.get('/icons', catchAsync(controller.getIcons));
router.get('/', catchAsync(controller.getAllRules));
router.get('/:id', catchAsync(controller.getRuleById));
router.patch('/:id', validate(UpdateNotificationRuleSchema), catchAsync(controller.updateRule));
router.delete('/:id', catchAsync(controller.deleteRule));

export default router;
