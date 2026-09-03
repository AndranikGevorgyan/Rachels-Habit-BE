import { Router } from 'express';
import { NotificationRuleController } from '../controllers/notification_rule.controller';
import { NotificationRuleService } from '../services/notification_rule.service';
import { NotificationRuleRepository } from '../repositories/notification_rule.repository';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();
const repository = new NotificationRuleRepository();
const service = new NotificationRuleService(repository);
const controller = new NotificationRuleController(service);

// Typically we would also protect these routes to admins only
router.use(authenticate);

router.post('/', controller.createRule);
router.get('/', controller.getAllRules);
router.get('/:id', controller.getRuleById);
router.patch('/:id', controller.updateRule);
router.delete('/:id', controller.deleteRule);

export default router;
