import { Router } from 'express';
import { cartController } from '../container';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validation.middleware';
import { addCartItemSchema, updateCartItemSchema, checkoutCartSchema } from '../dtos/cart.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

router.use(authenticate);

router.get('/', catchAsync(cartController.getCart));
router.post('/items', validate(addCartItemSchema), catchAsync(cartController.addItem));
router.patch(
  '/items/:productId',
  validate(updateCartItemSchema),
  catchAsync(cartController.updateItem),
);
router.delete('/items/:productId', catchAsync(cartController.removeItem));
router.delete('/unavailable', catchAsync(cartController.dismissUnavailableItem));
router.delete('/unavailable/:productId', catchAsync(cartController.dismissUnavailableItem));
router.post('/checkout', validate(checkoutCartSchema), catchAsync(cartController.checkout));
router.delete('/', catchAsync(cartController.clearCart));

export default router;
