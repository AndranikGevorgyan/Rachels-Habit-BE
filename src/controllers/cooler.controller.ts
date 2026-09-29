import { Request, Response } from 'express';
import { CoolerService } from '../services/cooler.service';
import {
  UpdateCoolerStatusInput,
  UpdateCoolerStatusParams,
  CreateCoolerInput,
  ListCoolersQuery,
} from '../dtos/cooler.dto';
import { RequiredAuthRequest } from '../middlewares/auth.middleware';

export class CoolerController {
  constructor(private readonly coolerService: CoolerService) {}

  createCooler = async (req: Request, res: Response): Promise<void> => {
    const { customerId, coolerCode } = req.body as CreateCoolerInput;
    const cooler = await this.coolerService.createCooler(customerId, coolerCode);
    res.status(201).json({ status: 'success', data: cooler });
  };

  listCoolers = async (req: Request, res: Response): Promise<void> => {
    const user = (req as RequiredAuthRequest).user;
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

    const updatedCooler = await this.coolerService.updateStatus(id, status);
    res.status(200).json({ status: 'success', data: updatedCooler });
  };
}
