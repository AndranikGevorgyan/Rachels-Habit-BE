import { Order, OrderWithDetails } from '../entities';

export function mapRelationalOrderToDetails(
  order: Order & {
    items: {
      productId: string;
      quantity: number;
      price: number;
      cost: number;
      product: { name: string };
    }[];
    users: { user: { id: string; name: string; email: string }; role: { name: string } }[];
  },
): OrderWithDetails {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    type: order.type,
    communicationChannel: order.communicationChannel,
    status: order.status,
    totalPrice: order.totalPrice,
    deliveryFee: order.deliveryFee,
    deliveryDate: order.deliveryDate,
    paymentStatus: order.paymentStatus,
    stripePaymentIntentId: order.stripePaymentIntentId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    quickbooksInvoiceId: order.quickbooksInvoiceId,
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.product?.name || '',
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
      frequency: (item as any).frequency || 'one_time',
    })),
    users: (order.users || []).map((userLink) => ({
      id: userLink.user?.id || '',
      name: userLink.user?.name || '',
      email: userLink.user?.email || '',
      role: userLink.role?.name || '',
    })),
  };
}
