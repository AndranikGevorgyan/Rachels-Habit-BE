/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { ProductService } from '../services/product.service';

export class ProductController {
  constructor(private readonly productService: ProductService) {}

  getProducts = async (req: Request, res: Response): Promise<void> => {
    const result = await this.productService.getProducts(req.query);

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        products: result,
      },
    });
  };

  getProductById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.productService.getProductById(id);

    res.status(200).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  createProduct = async (req: Request, res: Response): Promise<void> => {
    const result = await this.productService.createProduct(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  updateProduct = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.productService.updateProduct(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  getProductSuppliers = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.productService.getProductSuppliers(id);

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        suppliers: result,
      },
    });
  };

  getAllSuppliersHistory = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.productService.getAllSuppliersHistory();

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        history: result,
      },
    });
  };

  updateInventory = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const { stock } = req.body;

    const result = await this.productService.updateInventory(id, stock);

    res.status(200).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  reorderProducts = async (req: Request, res: Response): Promise<void> => {
    const { items } = req.body;
    await this.productService.reorderProducts(items);

    res.status(200).json({
      status: 'success',
      message: 'Products reordered successfully',
    });
  };
}
