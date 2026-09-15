import { Request, Response } from 'express';
import { ReceivingService } from '../services/receiving.service';

export class ReceivingController {
  constructor(private readonly receivingService: ReceivingService) {}

  getDeliveries = async (_req: Request, res: Response): Promise<void> => {
    const deliveries = await this.receivingService.getExpectedDeliveries();
    res.json({ data: deliveries });
  };

  validateDelivery = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.orderId;
    await this.receivingService.validateDelivery(orderId, req.body);
    res.json({ message: 'Delivery validated successfully' });
  };
}
