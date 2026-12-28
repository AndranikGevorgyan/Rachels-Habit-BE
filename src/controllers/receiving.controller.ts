import { Request, Response } from 'express';
import { IReceivingService } from '../interfaces/services/receiving.service.interface';
import { DEFAULT_CALENDAR_WEEKS_BACK } from '../utils/date.util';

export class ReceivingController {
  constructor(private readonly receivingService: IReceivingService) {}

  getDeliveries = async (req: Request, res: Response): Promise<void> => {
    const rawWeeksBack = req.query.weeksBack;
    const parsedWeeks =
      typeof rawWeeksBack === 'string' ? parseInt(rawWeeksBack, 10) : DEFAULT_CALENDAR_WEEKS_BACK;
    const weeksBack = isNaN(parsedWeeks) ? DEFAULT_CALENDAR_WEEKS_BACK : parsedWeeks;

    const deliveries = await this.receivingService.getExpectedDeliveries(weeksBack);
    res.json({ status: 'success', data: deliveries });
  };

  validateDelivery = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.orderId;
    await this.receivingService.validateDelivery(orderId, req.body);
    res.json({ status: 'success', data: { message: 'Delivery validated successfully' } });
  };
}
