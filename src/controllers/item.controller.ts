import { Request, Response } from 'express';
import { ItemService } from '../services/item.service';
import { generateCsv, mapItemToCsvRow } from '../utils/csv.util';

export class ItemController {
  constructor(private readonly itemService: ItemService) {}

  getItems = async (req: Request, res: Response): Promise<void> => {
    const { export: exportFormat, ...filters } = req.query;
    const result = await this.itemService.getItems(filters);

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.map(mapItemToCsvRow));
      res.header('Content-Type', 'text/csv');
      res.attachment('items_export.csv');
      res.send(csv);
      return;
    }

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        items: result,
      },
    });
  };

  getItemById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.itemService.getItemById(id);

    res.status(200).json({
      status: 'success',
      data: {
        item: result,
      },
    });
  };

  createItem = async (req: Request, res: Response): Promise<void> => {
    const result = await this.itemService.createItem(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        item: result,
      },
    });
  };

  updateItem = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.itemService.updateItem(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        item: result,
      },
    });
  };

  deleteItem = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.itemService.deleteItem(id);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };
}
