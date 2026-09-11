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
      status?:
        | 'requested'
        | 'packing'
        | 'on_route'
        | 'delivered'
        | 'cooler_pickup'
        | 'return'
        | 'cancelled'
        | 'archived';
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      communicationChannel?: 'quickbooks';
      status?:
        | 'requested'
        | 'packing'
        | 'on_route'
        | 'delivered'
        | 'cooler_pickup'
        | 'return'
        | 'cancelled'
        | 'archived';
      items?: { productId: string; quantity: number }[];
      orderUserLinks?: { userId: string; roleId: string }[];
    },
    updatedById: string,
    updatedByRoleId: string,
  ): Promise<OrderWithDetails | null>;
  updatePaymentStatusByIntentId(intentId: string, status: 'paid' | 'failed'): Promise<void>;
  updateStripeIntentId(orderId: string, intentId: string): Promise<void>;
  updateQuickbooksInvoiceId(orderId: string, invoiceId: string): Promise<void>;
  archiveOldOrders(daysOld: number): Promise<number>;
}
