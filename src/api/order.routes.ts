import { Router } from 'express';
import { orderService, orderCreationService, orderFulfillmentService } from '../container';
import { OrderController } from '../controllers/order.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  authenticate,
  requirePermission,
  requireAnyPermission,
} from '../middlewares/auth.middleware';
import {
  createOrderSchema,
  updateOrderStatusSchema,
  assignOrderSchema,
  assignPackerSchema,
  assignCoolerSchema,
  getOrdersQuerySchema,
  editOrderSchema,
  packOrderItemSchema,
  getWeeklyLimitQuerySchema,
  updateWeeklyLimitSchema,
} from '../dtos/order.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

const orderController = new OrderController(
  orderService,
  orderCreationService,
  orderFulfillmentService,
);

// Protect all order endpoints
router.use(authenticate);

router.post(
  '/',
  requirePermission('create:orders'),
  validate(createOrderSchema),
  catchAsync(orderController.createOrder),
);
router.get(
  '/',
  requirePermission('read:orders'),
  validate(getOrdersQuerySchema),
  catchAsync(orderController.getOrders),
);
router.get(
  '/distributor/aggregate-demand',
  requirePermission('manage:orders'),
  catchAsync(orderController.aggregateDemand),
);
router.get(
  '/weekly-limit',
  requirePermission('read:orders'),
  validate(getWeeklyLimitQuerySchema),
  catchAsync(orderController.getWeeklyLimit),
);
router.patch(
  '/weekly-limit',
  requirePermission('manage:orders'),
  validate(updateWeeklyLimitSchema),
  catchAsync(orderController.updateWeeklyLimit),
);
router.get('/:id', requirePermission('read:orders'), catchAsync(orderController.getOrderDetails));
router.get(
  '/:id/users',
  requirePermission('read:orders'),
  catchAsync(orderController.getOrderUsers),
);
router.patch(
  '/:id/assign',
  requirePermission('manage:orders'),
  validate(assignOrderSchema),
  catchAsync(orderController.assignOrder),
);
router.patch(
  '/:id/packer',
  requirePermission('update:order_status'),
  validate(assignPackerSchema),
  catchAsync(orderController.assignPacker),
);
router.patch(
  '/:id/cooler',
  requirePermission('update:order_status'),
  validate(assignCoolerSchema),
  catchAsync(orderController.assignCooler),
);
router.patch(
  '/:id/items/:itemId/pack',
  requirePermission('update:order_status'),
  validate(packOrderItemSchema),
  catchAsync(orderController.packOrderItem),
);
router.patch(
  '/:id/items/:itemId/unpack',
  requirePermission('update:order_status'),
  catchAsync(orderController.unpackOrderItem),
);
router.patch(
  '/:id/start-packing',
  requirePermission('update:order_status'),
  catchAsync(orderController.startPacking),
);
router.patch(
  '/:id/ready',
  requirePermission('update:order_status'),
  catchAsync(orderController.setCoolerReady),
);
router.patch(
  '/:id/load',
  requirePermission('update:order_status'),
  catchAsync(orderController.setOrderLoaded),
);
router.patch(
  '/:id/status',
  requireAnyPermission('update:order_status', 'update:orders'),
  validate(updateOrderStatusSchema),
  catchAsync(orderController.updateOrderStatus),
);
router.patch(
  '/:id',
  requirePermission('update:orders'),
  validate(editOrderSchema),
  catchAsync(orderController.editOrder),
);
router.get(
  '/:id/invoice-pdf',
  requirePermission('read:orders'),
  catchAsync(orderController.downloadInvoicePdf),
);
router.post(
  '/:id/confirm-payment',
  requireAnyPermission('create:orders', 'update:orders', 'manage:orders'),
  catchAsync(orderController.confirmPayment),
);

export default router;
