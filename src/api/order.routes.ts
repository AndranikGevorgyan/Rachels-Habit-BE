import { Router } from 'express';
import { orderService, quickbooksService } from '../container';
import { OrderController } from '../controllers/order.controller';
import { validate } from '../middlewares/validation.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import {
  createOrderSchema,
  updateOrderStatusSchema,
  assignOrderSchema,
  getOrdersQuerySchema,
  editOrderSchema,
} from '../dtos/order.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

const orderController = new OrderController(orderService, quickbooksService);

// Protect all order endpoints
router.use(authenticate);

router.post('/', validate(createOrderSchema), catchAsync(orderController.createOrder));
router.get('/', validate(getOrdersQuerySchema), catchAsync(orderController.getOrders));
router.get('/:id', catchAsync(orderController.getOrderDetails));
router.get('/:id/users', catchAsync(orderController.getOrderUsers));
router.patch('/:id/assign', validate(assignOrderSchema), catchAsync(orderController.assignOrder));
router.patch(
  '/:id/status',
  validate(updateOrderStatusSchema),
  catchAsync(orderController.updateOrderStatus),
);
router.patch('/:id', validate(editOrderSchema), catchAsync(orderController.editOrder));
router.get('/:id/invoice-pdf', catchAsync(orderController.downloadInvoicePdf));

export default router;
