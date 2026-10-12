import { ValidateDeliveryInput } from '../../dtos/receiving.dto';
import { ExpectedDelivery } from '../repositories/receiving.repository.interface';

export { ExpectedDelivery };

export interface IReceivingService {
  getExpectedDeliveries(): Promise<ExpectedDelivery[]>;
  validateDelivery(orderId: string, input: ValidateDeliveryInput): Promise<void>;
}
