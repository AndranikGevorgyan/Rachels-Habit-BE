import { Request, Response } from 'express';
import { IReceivingService } from '../interfaces/services/receiving.service.interface';

export class ReceivingController {
  constructor(private readonly receivingService: IReceivingService) {}

  getDeliveries = async (_req: Request, res: Response): Promise<void> => {
    const deliveries = await this.receivingService.getExpectedDeliveries();
    res.json({ status: 'success', data: deliveries });
  };

  validateDelivery = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.orderId;
    await this.receivingService.validateDelivery(orderId, req.body);
    res.json({ status: 'success', data: { message: 'Delivery validated successfully' } });
  };
}
