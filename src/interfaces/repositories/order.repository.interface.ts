import { OrderWithDetails } from '../../entities';
import { OrderStatus } from '../../shared/constants';

export interface IOrderRepository {
  create(
    orderData: {
      type: 'standard' | 'distributor';
      distributorId?: string;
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
  findByIdOrThrow(orderId: string): Promise<OrderWithDetails>;
  update(
    orderId: string,
    updateData: {
      status?: OrderStatus;
      packerId?: string;
      coolerId?: string;
      packingStartedAt?: Date;
      coolerReadyAt?: Date;
      loadedAt?: Date;
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      communicationChannel?: 'quickbooks';
      status?: OrderStatus;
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
  findActiveWeeklySubscriptions(): Promise<
    {
      userId: string;
      distributorId: string | null;
      type: 'standard' | 'distributor';
      communicationChannel: 'quickbooks' | null;
      items: { productId: string; quantity: number }[];
    }[]
  >;
}
