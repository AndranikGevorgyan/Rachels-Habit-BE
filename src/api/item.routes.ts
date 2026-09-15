import { Router } from 'express';
import { itemService } from '../container';
import { ItemController } from '../controllers/item.controller';
import { validate } from '../middlewares/validation.middleware';
import { getItemsQuerySchema, createItemSchema, updateItemSchema } from '../dtos/item.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const itemController = new ItemController(itemService);

router.get('/', validate(getItemsQuerySchema), catchAsync(itemController.getItems));
router.get('/:id', catchAsync(itemController.getItemById));

router.post(
  '/',
  authenticate,
  requirePermission('manage:inventory'),
  validate(createItemSchema),
  catchAsync(itemController.createItem),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  validate(updateItemSchema),
  catchAsync(itemController.updateItem),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(itemController.deleteItem),
);

export default router;
