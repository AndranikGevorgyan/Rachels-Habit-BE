import { Order, OrderItem } from '../../entities';

export interface ExpectedDelivery {
  date: Date;
  orders: (Order & {
    distributor: { name: string } | null;
    items: (OrderItem & {
      product: { name: string };
      unit?: string | null;
      sourceName?: string | null;
      sourceId?: string | null;
      categoryName?: string | null;
      itemCode?: string | null;
      status?: 'accepted' | 'rejected' | null;
      reason?: string | null;
      evidenceUrl?: string | null;
      expirationDate?: Date | null;
    })[];
  })[];
}

export interface IReceivingRepository {
  getExpectedDeliveries(): Promise<ExpectedDelivery[]>;
  markOrderReceived(
    orderId: string,
    itemsData: {
      productId: string;
      status: 'accepted' | 'rejected';
      reason?: string;
      evidenceUrl?: string;
      expirationDate?: string;
    }[],
  ): Promise<void>;
}
