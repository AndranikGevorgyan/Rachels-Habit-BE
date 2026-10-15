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

  updateCategory = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { id } = req.params;
    const category = await this.categoryService.updateCategory(id, req.body);
    res.status(200).json({
      status: 'success',
      data: { category },
    });
  };

  reorderCategories = async (
    req: Request<unknown, unknown, { items: { id: string; position: number }[] }>,
    res: Response,
  ): Promise<void> => {
    const { items } = req.body;
    await this.categoryService.reorderCategories(items);
    res.status(200).json({
      status: 'success',
      message: 'Categories reordered successfully',
    });
  };

  deleteCategory = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.categoryService.deleteCategory(id);
    res.status(204).send();
  };
}
