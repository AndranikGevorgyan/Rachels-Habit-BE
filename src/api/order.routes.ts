import { Router } from 'express';
import { OrderRepository } from '../repositories/order.repository';
import { UserRepository } from '../repositories/user.repository';
import { OrderService } from '../services/order.service';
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

const orderRepository = new OrderRepository();
const userRepository = new UserRepository();
const orderService = new OrderService(orderRepository, userRepository);
const orderController = new OrderController(orderService);

// Protect all order endpoints
router.use(authenticate);

router.post('/', validate(createOrderSchema), catchAsync(orderController.createOrder as any));
router.get('/', validate(getOrdersQuerySchema), catchAsync(orderController.getOrders as any));
router.get('/:id', catchAsync(orderController.getOrderDetails as any));
router.get('/:id/users', catchAsync(orderController.getOrderUsers as any));
router.patch(
  '/:id/assign',
  validate(assignOrderSchema),
  catchAsync(orderController.assignOrder as any),
);
router.patch(
  '/:id/status',
  validate(updateOrderStatusSchema),
  catchAsync(orderController.updateOrderStatus as any),
);
router.patch('/:id', validate(editOrderSchema), catchAsync(orderController.editOrder as any));

export default router;
