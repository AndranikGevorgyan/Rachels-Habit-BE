import { OrderWithDetails } from '../../entities';

export interface IOrderRepository {
  create(
    orderData: {
      type: 'standard' | 'distributor';
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
    orderUserLinks: { userId: string; roleId: string }[],
  ): Promise<OrderWithDetails>;
  findAll(filter: {
    userId?: string;
    type?: 'standard' | 'distributor';
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
    deliveryDate?: string;
  }): Promise<{ data: OrderWithDetails[]; total: number }>;
  findById(orderId: string): Promise<OrderWithDetails | null>;
  update(
    orderId: string,
    updateData: {
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      communicationChannel?: 'quickbooks';
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      items?: { productId: string; quantity: number }[];
      orderUserLinks?: { userId: string; roleId: string }[];
    },
    updatedById: string,
    updatedByRoleId: string,
  ): Promise<OrderWithDetails | null>;
  updatePaymentStatusByIntentId(intentId: string, status: 'paid' | 'failed'): Promise<void>;
  updateStripeIntentId(orderId: string, intentId: string): Promise<void>;
}
