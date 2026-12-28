import { ValidateDeliveryInput } from '../../dtos/receiving.dto';
import { ExpectedDelivery } from '../repositories/receiving.repository.interface';

export { ExpectedDelivery };

export interface IReceivingService {
  getExpectedDeliveries(weeksBack?: number, referenceDate?: Date): Promise<ExpectedDelivery[]>;
  validateDelivery(orderId: string, input: ValidateDeliveryInput): Promise<void>;
}
