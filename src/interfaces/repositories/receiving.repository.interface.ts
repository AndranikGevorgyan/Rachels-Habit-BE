import { Order, OrderItem } from '../../entities';

export interface ExpectedDelivery {
  date: Date;
  orders: (Order & {
    distributor: { name: string } | null;
    items: (OrderItem & { product: { name: string } })[];
  })[];
}

export interface IReceivingRepository {
  getExpectedDeliveries(): Promise<ExpectedDelivery[]>;
  markOrderReceived(
    orderId: string,
    acceptedProductIds: string[],
    rejectedItemsData: {
      productId: string;
      quantity: number;
      reason: string;
      evidenceUrl?: string;
    }[],
  ): Promise<void>;
}
