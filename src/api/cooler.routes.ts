import { Router } from 'express';
import { CoolerController } from '../controllers/cooler.controller';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validation.middleware';
import {
  updateCoolerStatusSchema,
  createCoolerSchema,
  listCoolersQuerySchema,
} from '../dtos/cooler.dto';
import { catchAsync } from '../middlewares/async.middleware';

import { coolerService } from '../container';

const router = Router();
const controller = new CoolerController(coolerService);

router.use(authenticate);

router.get(
  '/',
  requirePermission('read:coolers'),
  validate(listCoolersQuerySchema),
  catchAsync(controller.listCoolers),
);
router.post(
  '/',
  requirePermission('manage:coolers'),
  validate(createCoolerSchema),
  catchAsync(controller.createCooler),
);
router.patch(
  '/:id/status',
  requirePermission('manage:coolers'),
  validate(updateCoolerStatusSchema),
  catchAsync(controller.updateStatus),
);

export default router;
