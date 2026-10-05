import { Router } from 'express';
import { categoryService } from '../container';
import { CategoryController } from '../controllers/category.controller';
import { validate } from '../middlewares/validation.middleware';
import { createCategorySchema } from '../dtos/category.dto';
import { updateCategorySchema } from '../dtos/category.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const categoryController = new CategoryController(categoryService);

router.get(
  '/',
  authenticate,
  requirePermission('read:categories'),
  catchAsync(categoryController.getCategories),
);
router.post(
  '/',
  authenticate,
  requirePermission('manage:categories'),
  validate(createCategorySchema),
  catchAsync(categoryController.createCategory),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:categories'),
  validate(updateCategorySchema),
  catchAsync(categoryController.updateCategory),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:categories'),
  catchAsync(categoryController.deleteCategory),
);

export default router;
