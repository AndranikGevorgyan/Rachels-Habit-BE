import { Router } from 'express';
import { ReceivingController } from '../controllers/receiving.controller';
import { validate } from '../middlewares/validation.middleware';
import { validateDeliverySchema } from '../dtos/receiving.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { receivingService } from '../container';

const router = Router();
const receivingController = new ReceivingController(receivingService);

router.use(authenticate);

router.get(
  '/deliveries',
  requirePermission('manage:receiving'),
  catchAsync(receivingController.getDeliveries),
);

router.post(
  '/:orderId/validate',
  requirePermission('manage:receiving'),
  validate(validateDeliverySchema),
  catchAsync(receivingController.validateDelivery),
);

export default router;
