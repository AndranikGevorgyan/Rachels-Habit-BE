import { Router } from 'express';
import { subcategoryService } from '../container';
import { SubcategoryController } from '../controllers/subcategory.controller';
import { validate } from '../middlewares/validation.middleware';
import { createSubcategorySchema, updateSubcategorySchema } from '../dtos/subcategory.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const subcategoryController = new SubcategoryController(subcategoryService);

router.get(
  '/',
  authenticate,
  requirePermission('read:categories'),
  catchAsync(subcategoryController.getSubcategories),
);
router.post(
  '/',
  authenticate,
  requirePermission('manage:categories'),
  validate(createSubcategorySchema),
  catchAsync(subcategoryController.createSubcategory),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:categories'),
  validate(updateSubcategorySchema),
  catchAsync(subcategoryController.updateSubcategory),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:categories'),
  catchAsync(subcategoryController.deleteSubcategory),
);

export default router;
