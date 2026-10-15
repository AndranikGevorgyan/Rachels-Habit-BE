import { Request, Response } from 'express';
import { SubcategoryService } from '../services/subcategory.service';

export class SubcategoryController {
  constructor(private subcategoryService: SubcategoryService) {}

  createSubcategory = async (req: Request, res: Response) => {
    const subcategory = await this.subcategoryService.createSubcategory(req.body);
    res
      .status(201)
      .json({ status: 'success', data: subcategory, message: 'Subcategory created successfully' });
  };

  getSubcategories = async (req: Request, res: Response) => {
    const { categoryId } = req.query;
    const subcategories = await this.subcategoryService.getSubcategories(categoryId as string);
    res.status(200).json({
      status: 'success',
      data: subcategories,
      message: 'Subcategories retrieved successfully',
    });
  };

  updateSubcategory = async (req: Request, res: Response) => {
    const { id } = req.params;
    const subcategory = await this.subcategoryService.updateSubcategory(id, req.body);
    res
      .status(200)
      .json({ status: 'success', data: subcategory, message: 'Subcategory updated successfully' });
  };

  reorderSubcategories = async (
    req: Request<unknown, unknown, { items: { id: string; position: number }[] }>,
    res: Response,
  ) => {
    const { items } = req.body;
    await this.subcategoryService.reorderSubcategories(items);
    res.status(200).json({
      status: 'success',
      message: 'Subcategories reordered successfully',
    });
  };

  deleteSubcategory = async (req: Request, res: Response) => {
    const { id } = req.params;
    await this.subcategoryService.deleteSubcategory(id);
    res.status(200).json({ status: 'success', message: 'Subcategory deleted successfully' });
  };
}
