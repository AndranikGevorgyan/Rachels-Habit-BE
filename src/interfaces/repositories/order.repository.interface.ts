import { OrderUnavailableItem, OrderWithDetails } from '../../entities';
import { OrderStatus } from '../../shared/constants';
import { Transaction } from '../../db/connection';

export interface IOrderRepository {
  create(
    orderData: {
      type: 'standard' | 'distributor';
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
      totalPrice?: number;
      tax?: number;
      deliveryFee?: number;
      orderCode: string;
      deliveryCode?: string;
      paymentStatus?: 'unpaid' | 'paid' | 'failed' | 'refunded' | 'cancelled';
      skipRestoreInventoryOnEdit?: boolean;
      packingNotes?: string | null;
      customerNotes?: string | null;
      unavailableItems?: OrderUnavailableItem[];
    },
    items: {
      productId: string;
      quantity: number;
      price?: number;
      cost?: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    }[],
    orderUserLinks: { userId: string; roleId: string }[],
    tx?: Transaction,
  ): Promise<OrderWithDetails>;
  findAll(filter: {
    userId?: string;
    type?: 'standard' | 'distributor';
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
    deliveryDate?: string;
    startDate?: string;
    endDate?: string;
    weeksBack?: number;
    active?: boolean;
    pendingStorage?: boolean;
    packerId?: string;
    search?: string;
    orderCode?: string;
    deliveryCode?: string;
    customerCode?: string;
    userCode?: string;
    itemCode?: string;
    distributorCode?: string;
  }): Promise<{ data: OrderWithDetails[]; total: number }>;
  findById(orderId: string, tx?: Transaction): Promise<OrderWithDetails | null>;
  findStandardOrderByCustomerAndDateRange(
    customerId: string,
    startDate: Date,
    endDate: Date,
    tx?: Transaction,
  ): Promise<OrderWithDetails | null>;
  findOrderUsers(orderId: string): Promise<OrderWithDetails['users'] | null>;
  findByIdOrThrow(orderId: string): Promise<OrderWithDetails>;
  update(
    orderId: string,
    updateData: {
      status?: OrderStatus;
      paymentStatus?: 'unpaid' | 'paid' | 'failed' | 'refunded' | 'cancelled';
      packerId?: string | null;
      coolerId?: string | null;
      packingNotes?: string | null;
      customerNotes?: string | null;
      packingStartedAt?: Date;
      coolerReadyAt?: Date | null;
      loadedAt?: Date;
      onRouteAt?: Date;
      deliveredAt?: Date;
      coolerPickedUpAt?: Date;
      returnedAt?: Date;
      cancelledAt?: Date;
      archivedAt?: Date;
      totalPrice?: number;
      tax?: number;
      deliveryFee?: number;
      deliveryCode?: string;
      receivedAt?: Date;
      validatedAt?: Date;
    },
    updatedById?: string,
    updatedByRoleId?: string,
    tx?: Transaction,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?: OrderStatus;
      deliveryDate?: Date;
      items?: {
        productId: string;
        quantity: number;
        price?: number;
        cost?: number;
        frequency?: 'one_time' | 'weekly';
        preOrderInformation?: string | null;
      }[];
      orderUserLinks?: { userId: string; roleId: string }[];
      totalPrice?: number;
      tax?: number;
      deliveryFee?: number;
      deliveryCode?: string;
      paymentStatus?: 'unpaid' | 'paid' | 'failed' | 'refunded' | 'cancelled';
      skipRestoreInventoryOnEdit?: boolean;
      packingNotes?: string | null;
      customerNotes?: string | null;
      unavailableItems?: OrderUnavailableItem[];
    },
    updatedById: string,
    updatedByRoleId: string,
    tx?: Transaction,
  ): Promise<OrderWithDetails | null>;
  updatePaymentStatusByIntentId(
    intentId: string,
    status: 'paid' | 'failed' | 'refunded' | 'cancelled',
  ): Promise<void>;
  updateStripeIntentId(orderId: string, intentId: string, tx?: Transaction): Promise<void>;
  updateQuickbooksInvoiceId(orderId: string, invoiceId: string, tx?: Transaction): Promise<void>;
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
  updateOrderItem(
    orderId: string,
    productId: string,
    updateData: {
      coolerId?: string | null;
      inventoryRecordId?: string | null;
      packed?: boolean;
      packedQuantity?: number | null;
      picks?: { inventoryRecordId: string; location: string; quantity: number }[] | null;
    },
    tx?: Transaction,
  ): Promise<boolean>;
  updateOrderItemsCooler?(
    orderId: string,
    coolerId: string | null,
    tx?: Transaction,
  ): Promise<void>;
  countDeliveredOrdersByUserId(userId: string): Promise<number>;
  hasActiveOrdersByUserId(userId: string): Promise<boolean>;
  findActiveOrderByCoolerId(
    coolerId: string,
    excludeOrderId?: string,
  ): Promise<{ id: string; orderCode: string | null; status: string } | null>;
  countStandardOrdersInDateRange(startDate: Date, endDate: Date, tx?: Transaction): Promise<number>;
  aggregateDistributorDemand(deliveryDate?: Date): Promise<DistributorDemandItem[]>;
  getDemandDates(options?: {
    weeksBack?: number;
    type?: 'standard' | 'distributor';
    userId?: string;
    referenceDate?: Date;
  }): Promise<{ deliveryDate: Date; orderCount: number }[]>;
  advanceScheduledOrders(now?: Date): Promise<{ onRouteCount: number; coolerPickupCount: number }>;
}

export interface DistributorDemandItem {
  itemId: string;
  productId: string;
  itemCode: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  categoryPosition?: number;
  customerOrderTotal: number;
  inStock: number;
  quantityReceiving: number;
  dateReceivingBy: Date | null;
  deliveryDate?: Date | null;
  distributorDeliveryDate?: Date | null;
  distributorDeliverySchedule?: unknown;
  distributorId: string;
  distributorName: string;
  sourceId: string | null;
  sourceName: string | null;
  buyingPrice: number;
  unit?: string | null;
  buyingUnit: string | null;
  singleItemUnit: string | null;
  qtyPerUnit: number;
  qtyNeeded?: number;
  lineSubtotal?: number;
}
