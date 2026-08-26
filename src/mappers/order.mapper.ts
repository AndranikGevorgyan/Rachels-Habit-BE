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
    deliveryDate: order.deliveryDate,
    paymentStatus: order.paymentStatus,
    stripePaymentIntentId: order.stripePaymentIntentId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.product?.name || '',
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
    })),
    users: (order.users || []).map((userLink) => ({
      id: userLink.user?.id || '',
      name: userLink.user?.name || '',
      email: userLink.user?.email || '',
      role: userLink.role?.name || '',
    })),
  };
}
