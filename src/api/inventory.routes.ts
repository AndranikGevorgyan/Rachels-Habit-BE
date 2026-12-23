import { Router } from 'express';
import { inventoryService } from '../container';
import { InventoryController } from '../controllers/inventory.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getInventoryQuerySchema,
  createInventorySchema,
  updateInventorySchema,
  adjustInventorySchema,
  adjustItemInventorySchema,
  storeInventorySchema,
  splitInventorySchema,
} from '../dtos/inventory.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const inventoryController = new InventoryController(inventoryService);

router.get(
  '/',
  authenticate,
  requirePermission('read:inventory'),
  validate(getInventoryQuerySchema),
  catchAsync(inventoryController.getInventory),
);

router.get(
  '/locations',
  authenticate,
  requirePermission('read:inventory'),
  catchAsync(inventoryController.getLocations),
);

router.get(
  '/:id',
  authenticate,
  requirePermission('read:inventory'),
  catchAsync(inventoryController.getInventoryById),
);

router.post(
  '/',
  authenticate,
  requirePermission('manage:inventory'),
  validate(createInventorySchema),
  catchAsync(inventoryController.createInventory),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  validate(updateInventorySchema),
  catchAsync(inventoryController.updateInventory),
);

router.patch(
  '/:id/adjust',
  authenticate,
  requirePermission('manage:inventory'),
  validate(adjustInventorySchema),
  catchAsync(inventoryController.adjustInventory),
);

router.post(
  '/adjust',
  authenticate,
  requirePermission('manage:inventory'),
  validate(adjustItemInventorySchema),
  catchAsync(inventoryController.adjustInventoryByItem),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(inventoryController.deleteInventory),
);

router.post(
  '/store',
  authenticate,
  requirePermission('manage:inventory'),
  validate(storeInventorySchema),
  catchAsync(inventoryController.storeInventory),
);

router.post(
  '/:id/split',
  authenticate,
  requirePermission('manage:inventory'),
  validate(splitInventorySchema),
  catchAsync(inventoryController.splitInventory),
);

export default router;
