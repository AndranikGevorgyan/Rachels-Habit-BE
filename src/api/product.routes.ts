import { Router } from 'express';
import { ProductRepository } from '../repositories/product.repository';
import { ProductService } from '../services/product.service';
import { ProductController } from '../controllers/product.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getProductsQuerySchema,
  createProductSchema,
  reorderProductsSchema,
} from '../dtos/product.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();

const productRepository = new ProductRepository();
const productService = new ProductService(productRepository);
const productController = new ProductController(productService);

router.get('/', validate(getProductsQuerySchema), catchAsync(productController.getProducts));
router.post('/', validate(createProductSchema), catchAsync(productController.createProduct));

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
