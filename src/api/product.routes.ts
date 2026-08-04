import { Router } from 'express';
import { ProductRepository } from '../repositories/product.repository';
import { ProductService } from '../services/product.service';
import { ProductController } from '../controllers/product.controller';
import { validate } from '../middlewares/validation.middleware';
import { getProductsQuerySchema, createProductSchema } from '../dtos/product.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, authorize } from '../middlewares/auth.middleware';

const router = Router();

const productRepository = new ProductRepository();
const productService = new ProductService(productRepository);
const productController = new ProductController(productService);

router.get('/', validate(getProductsQuerySchema), catchAsync(productController.getProducts));
router.post('/', validate(createProductSchema), catchAsync(productController.createProduct));

router.get(
  '/suppliers',
  authenticate,
  authorize('admin', 'warehouse'),
  catchAsync(productController.getAllSuppliersHistory),
);

router.get(
  '/:id/suppliers',
  authenticate,
  authorize('admin', 'warehouse'),
  catchAsync(productController.getProductSuppliers),
);

router.patch(
  '/:id/inventory',
  authenticate,
  authorize('admin', 'warehouse'),
  catchAsync(productController.updateInventory),
);

export default router;
