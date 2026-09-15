import { Request, Response } from 'express';
import { ProductService } from '../services/product.service';
import { GetProductsQueryInput, CreateProductInput, UpdateProductInput } from '../dtos/product.dto';

export class ProductController {
  constructor(private readonly productService: ProductService) {}

  getProducts = async (
    req: Request<unknown, unknown, unknown, GetProductsQueryInput>,
    res: Response,
  ): Promise<void> => {
    const result = await this.productService.getProducts(req.query);

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        products: result,
      },
    });
  };

  getProductById = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.productService.getProductById(id);

    res.status(200).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  createProduct = async (
    req: Request<unknown, unknown, CreateProductInput>,
    res: Response,
  ): Promise<void> => {
    const result = await this.productService.createProduct(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  updateProduct = async (
    req: Request<{ id: string }, unknown, UpdateProductInput>,
    res: Response,
  ): Promise<void> => {
    const { id } = req.params;
    const result = await this.productService.updateProduct(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        product: result,
      },
    });
  };

  reorderProducts = async (
    req: Request<unknown, unknown, { items: { id: string; position: number }[] }>,
    res: Response,
  ): Promise<void> => {
    const { items } = req.body;
    await this.productService.reorderProducts(items);

    res.status(200).json({
      status: 'success',
      message: 'Products reordered successfully',
    });
  };

  deleteProduct = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.productService.deleteProduct(id);
    res.status(204).send();
  };
}
