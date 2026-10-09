import { Request, Response } from 'express';
import { InventoryService } from '../services/inventory.service';

export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  getInventory = async (req: Request, res: Response): Promise<void> => {
    const result = await this.inventoryService.getInventory(req.query);

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        inventory: result,
      },
    });
  };

  getInventoryById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.inventoryService.getInventoryById(id);

    res.status(200).json({
      status: 'success',
      data: {
        inventory: result,
      },
    });
  };

  createInventory = async (req: Request, res: Response): Promise<void> => {
    const result = await this.inventoryService.createInventory(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        inventory: result,
      },
    });
  };

  updateInventory = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.inventoryService.updateInventory(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        inventory: result,
      },
    });
  };

  deleteInventory = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.inventoryService.deleteInventory(id);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };

  storeInventory = async (req: Request, res: Response): Promise<void> => {
    const result = await this.inventoryService.storeInventory(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        inventory: result,
      },
    });
  };

  splitInventory = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.inventoryService.splitInventory(id, req.body);

    res.status(201).json({
      status: 'success',
      data: {
        inventory: result,
      },
    });
  };

  getLocations = async (_req: Request, res: Response): Promise<void> => {
    const locations = await this.inventoryService.getLocations();
    res.status(200).json({
      status: 'success',
      data: {
        locations,
      },
    });
  };
}
