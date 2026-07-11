import { Router } from 'express';
import { CategoryRepository } from '../repositories/category.repository';
import { CategoryService } from '../services/category.service';
import { CategoryController } from '../controllers/category.controller';
import { validate } from '../middlewares/validation.middleware';
import { createCategorySchema } from '../dtos/category.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const categoryRepository = new CategoryRepository();
const categoryService = new CategoryService(categoryRepository);
const categoryController = new CategoryController(categoryService);

router.get('/', catchAsync(categoryController.getCategories));
router.post('/', validate(createCategorySchema), catchAsync(categoryController.createCategory));

export default router;
