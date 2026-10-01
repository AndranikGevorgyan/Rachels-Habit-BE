import { Router } from 'express';
import {
  orderService,
  orderCreationService,
  quickbooksService,
  orderFulfillmentService,
} from '../container';
import { OrderController } from '../controllers/order.controller';
import { validate } from '../middlewares/validation.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import {
  createOrderSchema,
  updateOrderStatusSchema,
  assignOrderSchema,
  assignPackerSchema,
  assignCoolerSchema,
  getOrdersQuerySchema,
  editOrderSchema,
} from '../dtos/order.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

const orderController = new OrderController(
  orderService,
  orderCreationService,
  orderFulfillmentService,
  quickbooksService,
);

// Protect all order endpoints
router.use(authenticate);

router.post('/', validate(createOrderSchema), catchAsync(orderController.createOrder));
router.get('/', validate(getOrdersQuerySchema), catchAsync(orderController.getOrders));
router.get(
  '/distributor/aggregate-demand',
  requirePermission('manage:orders'),
  catchAsync(orderController.aggregateDemand),
);
router.get('/:id', catchAsync(orderController.getOrderDetails));
router.get('/:id/users', catchAsync(orderController.getOrderUsers));
router.patch(
  '/:id/assign',
  requirePermission('manage:orders'),
  validate(assignOrderSchema),
  catchAsync(orderController.assignOrder),
);
router.patch(
  '/:id/packer',
  requirePermission('manage:orders'),
  validate(assignPackerSchema),
  catchAsync(orderController.assignPacker),
);
router.patch(
  '/:id/cooler',
  requirePermission('manage:orders'),
  validate(assignCoolerSchema),
  catchAsync(orderController.assignCooler),
);
router.patch(
  '/:id/start-packing',
  requirePermission('manage:orders'),
  catchAsync(orderController.startPacking),
);
router.patch(
  '/:id/ready',
  requirePermission('manage:orders'),
  catchAsync(orderController.setCoolerReady),
);
router.patch(
  '/:id/load',
  requirePermission('manage:orders'),
  catchAsync(orderController.setOrderLoaded),
);
router.patch(
  '/:id/status',
  validate(updateOrderStatusSchema),
  catchAsync(orderController.updateOrderStatus),
);
router.patch('/:id', validate(editOrderSchema), catchAsync(orderController.editOrder));
router.get('/:id/invoice-pdf', catchAsync(orderController.downloadInvoicePdf));

export default router;
