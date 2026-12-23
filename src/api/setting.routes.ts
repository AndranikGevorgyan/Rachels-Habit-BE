import { Router } from 'express';
import { cartController } from '../container';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validation.middleware';
import { updateInventoryLimitSettingSchema } from '../dtos/cart.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

router.use(authenticate);

router.get('/inventory-limit', catchAsync(cartController.getInventoryLimitSetting));
router.patch(
  '/inventory-limit',
  requirePermission('manage:products'),
  validate(updateInventoryLimitSettingSchema),
  catchAsync(cartController.updateInventoryLimitSetting),
);

export default router;
