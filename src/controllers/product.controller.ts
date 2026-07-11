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

  createProduct = async (req: Request, res: Response): Promise<void> => {
    const result = await this.productService.createProduct(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };
}
