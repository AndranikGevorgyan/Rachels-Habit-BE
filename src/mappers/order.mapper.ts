import { Order, OrderWithDetails } from '../entities';

export function mapRelationalOrderToDetails(
  order: Order & {
    items: {
      productId: string;
      quantity: number;
      price: number;
      cost: number;
      frequency?: 'one_time' | 'weekly';
      product: { merchandisingName?: string | null };
    }[];
    users: {
      user: { id: string; name: string; email: string; customerCode?: string | null };
      role: { name: string };
    }[];
  },
): OrderWithDetails {
  return {
    id: order.id,
    orderCode: order.orderCode,
    orderNumber: order.orderNumber,
    type: order.type,
    distributorId: order.distributorId,
    communicationChannel: order.communicationChannel,
    status: order.status,
    totalPrice: order.totalPrice,
    deliveryFee: order.deliveryFee,
    deliveryDate: order.deliveryDate,
    paymentStatus: order.paymentStatus,
    stripePaymentIntentId: order.stripePaymentIntentId,
    deliveryCode: order.deliveryCode,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    quickbooksInvoiceId: order.quickbooksInvoiceId,
    packerId: order.packerId,
    coolerId: order.coolerId,
    packingStartedAt: order.packingStartedAt,
    coolerReadyAt: order.coolerReadyAt,
    loadedAt: order.loadedAt,
    receivedAt: order.receivedAt,
    validatedAt: order.validatedAt,
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.product?.merchandisingName || '',
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
      frequency: item.frequency || 'one_time',
    })),
    users: (order.users || []).map((userLink) => ({
      id: userLink.user?.id || '',
      name: userLink.user?.name || '',
      email: userLink.user?.email || '',
      customerCode: userLink.user?.customerCode || null,
      role: userLink.role?.name || '',
    })),
  };
}
