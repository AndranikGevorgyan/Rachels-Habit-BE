import { Request, Response } from 'express';
import { DistributorService } from '../services/distributor.service';

export class DistributorController {
  constructor(private readonly distributorService: DistributorService) {}

  getDistributors = async (req: Request, res: Response): Promise<void> => {
    const result = await this.distributorService.getDistributors(req.query);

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
