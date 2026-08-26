import { Router } from 'express';
import { categoryService } from '../container';
import { CategoryController } from '../controllers/category.controller';
import { validate } from '../middlewares/validation.middleware';
import { createCategorySchema } from '../dtos/category.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const categoryController = new CategoryController(categoryService);

router.get('/', catchAsync(categoryController.getCategories));
router.post('/', validate(createCategorySchema), catchAsync(categoryController.createCategory));

export default router;
