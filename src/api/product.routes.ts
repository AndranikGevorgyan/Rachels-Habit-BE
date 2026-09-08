/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from 'express';
import { productService } from '../container';
import { ProductController } from '../controllers/product.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getProductsQuerySchema,
  createProductSchema,
  updateProductSchema,
  reorderProductsSchema,
} from '../dtos/product.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();

const productController = new ProductController(productService);

router.get('/', validate(getProductsQuerySchema), catchAsync(productController.getProducts));
router.get('/:id', catchAsync(productController.getProductById));
router.post('/', validate(createProductSchema), catchAsync(productController.createProduct));
router.patch('/:id', validate(updateProductSchema), catchAsync(productController.updateProduct));

router.patch(
  '/reorder',
  authenticate,
  requirePermission('manage:inventory'),
  validate(reorderProductsSchema),
  catchAsync(productController.reorderProducts),
);

router.get(
  '/suppliers',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(productController.getAllSuppliersHistory),
);

router.get(
  '/:id/suppliers',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(productController.getProductSuppliers),
);

router.patch(
  '/:id/inventory',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(productController.updateInventory),
);

export default router;
