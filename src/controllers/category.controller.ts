import { Request, Response } from 'express';
import { CategoryService } from '../services/category.service';

export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  getCategories = async (_req: Request, res: Response): Promise<void> => {
    const categories = await this.categoryService.getCategories();
    res.status(200).json({
      status: 'success',
      data: { categories },
    });
  };

  createCategory = async (req: Request, res: Response): Promise<void> => {
    const category = await this.categoryService.createCategory(req.body);
    res.status(201).json({
      status: 'success',
      data: { category },
    });
  };
}
