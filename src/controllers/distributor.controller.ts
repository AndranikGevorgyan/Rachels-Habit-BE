import { Request, Response } from 'express';
import { DistributorService } from '../services/distributor.service';
import { generateCsv, mapDistributorToCsvRow } from '../utils/csv.util';

export class DistributorController {
  constructor(private readonly distributorService: DistributorService) {}

  getDistributors = async (req: Request, res: Response): Promise<void> => {
    const { export: exportFormat, ...filters } = req.query;
    const result = await this.distributorService.getDistributors(filters);

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.map(mapDistributorToCsvRow));
      res.header('Content-Type', 'text/csv');
      res.attachment('distributors_export.csv');
      res.send(csv);
      return;
    }

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        distributors: result,
      },
    });
  };

  getDistributorById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.distributorService.getDistributorById(id);

    res.status(200).json({
      status: 'success',
      data: {
        distributor: result,
      },
    });
  };

  createDistributor = async (req: Request, res: Response): Promise<void> => {
    const result = await this.distributorService.createDistributor(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        distributor: result,
      },
    });
  };

  updateDistributor = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.distributorService.updateDistributor(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        distributor: result,
      },
    });
  };

  deleteDistributor = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.distributorService.deleteDistributor(id);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };
}
