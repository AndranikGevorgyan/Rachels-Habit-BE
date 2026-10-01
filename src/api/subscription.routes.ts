import { Router } from 'express';
import { subscriptionController } from '../container';
import { authenticate } from '../middlewares/auth.middleware';
import { catchAsync } from '../middlewares/async.middleware';
import { validate } from '../middlewares/validation.middleware';
import { updateSubscriptionItemsSchema, createSubscriptionSchema } from '../dtos/subscription.dto';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  validate(createSubscriptionSchema),
  catchAsync(subscriptionController.createSubscription),
);
router.get('/my-subscription', catchAsync(subscriptionController.getMySubscription));
router.post('/:id/skip', catchAsync(subscriptionController.skipWeek));
router.post('/:id/cancel', catchAsync(subscriptionController.cancelSubscription));
router.patch(
  '/:id/items',
  validate(updateSubscriptionItemsSchema),
  catchAsync(subscriptionController.updateItems),
);

export default router;
