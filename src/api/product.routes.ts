import { Router } from 'express';
import { productService, cartController } from '../container';
import { ProductController } from '../controllers/product.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getProductsQuerySchema,
  createProductSchema,
  updateProductSchema,
  reorderProductsSchema,
} from '../dtos/product.dto';
import { updateInventoryLimitSettingSchema } from '../dtos/cart.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();

const productController = new ProductController(productService);

router.get('/', validate(getProductsQuerySchema), catchAsync(productController.getProducts));
router.get('/inventory-limit', authenticate, catchAsync(cartController.getInventoryLimitSetting));
router.patch(
  '/inventory-limit',
  authenticate,
  requirePermission('manage:products'),
  validate(updateInventoryLimitSettingSchema),
  catchAsync(cartController.updateInventoryLimitSetting),
);
router.patch(
  '/reorder',
  authenticate,
  requirePermission('manage:products'),
  validate(reorderProductsSchema),
  catchAsync(productController.reorderProducts),
);

router.get('/:id', catchAsync(productController.getProductById));
router.post(
  '/',
  authenticate,
  requirePermission('manage:products'),
  validate(createProductSchema),
  catchAsync(productController.createProduct),
);
router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:products'),
  validate(updateProductSchema),
  catchAsync(productController.updateProduct),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:products'),
  catchAsync(productController.deleteProduct),
);

// Removed legacy routes for supplier and inventory

export default router;
