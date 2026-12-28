import { Order, OrderItem } from '../../entities';

export interface ExpectedDelivery {
  date: Date;
  orders: (Order & {
    distributor: { name: string } | null;
    items: (OrderItem & {
      itemId?: string | null;
      product: { id?: string; name: string; itemId?: string | null };
      unit?: string | null;
      buyingUnit?: string | null;
      singleItemUnit?: string | null;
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
  getExpectedDeliveries(weeksBack?: number, referenceDate?: Date): Promise<ExpectedDelivery[]>;
  markOrderReceived(
    orderId: string,
    itemsData: {
      productId: string;
      status: 'accepted' | 'rejected';
      quantity?: number;
      reasons?: string[];
      evidenceUrls?: string[];
      expirationDate?: string;
    }[],
    options?: {
      newTotalPrice?: number;
      rejectedItemsToInsert?: {
        orderId: string;
        productId: string;
        quantity: number;
        reasons: string[];
        evidenceUrls?: string[];
      }[];
    },
  ): Promise<void>;
}
