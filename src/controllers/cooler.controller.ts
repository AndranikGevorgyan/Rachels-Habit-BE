import { Request, Response } from 'express';
import { CoolerService } from '../services/cooler.service';
import {
  UpdateCoolerStatusInput,
  UpdateCoolerStatusParams,
  CreateCoolerInput,
  ListCoolersQuery,
} from '../dtos/cooler.dto';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';

export class CoolerController {
  constructor(private readonly coolerService: CoolerService) {}

  createCooler = async (req: Request, res: Response): Promise<void> => {
    const { customerId } = req.body as CreateCoolerInput;
    const user = (req as AuthenticatedRequest).user!;

    const cooler = await this.coolerService.createCooler(customerId, user.permissions);
    res.status(201).json({ status: 'success', data: cooler });
  };

  listCoolers = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const { status, customerId } = req.query as ListCoolersQuery;

    const coolers = await this.coolerService.listCoolers(user.id, user.permissions, {
      status,
      customerId,
    });
    res.status(200).json({ status: 'success', data: coolers });
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as UpdateCoolerStatusParams;
    const { status } = req.body as UpdateCoolerStatusInput;
    const user = (req as AuthenticatedRequest).user!;

    const updatedCooler = await this.coolerService.updateStatus(
      id,
      status,
      user.id,
      user.permissions,
    );
    res.status(200).json({ status: 'success', data: updatedCooler });
  };
}
