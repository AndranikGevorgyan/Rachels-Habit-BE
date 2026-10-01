import { Order, OrderWithDetails } from '../entities';

export function mapRelationalOrderToDetails(
  order: Order & {
    items: {
      productId: string;
      quantity: number;
      price: number;
      cost: number;
      frequency?: 'one_time' | 'weekly';
      product: {
        merchandisingName?: string | null;
        item?: {
          itemCode?: string | null;
          source?: { id: string; name: string } | null;
          category?: { name: string } | null;
        } | null;
      };
    }[];
    users: {
      user: {
        id: string;
        name: string;
        email: string;
        customerCode?: string | null;
        address?: string | null;
        aptUnit?: string | null;
        city?: string | null;
        state?: string | null;
        zipCode?: string | null;
      };
      role: { name: string };
    }[];
    packer?: { id: string; name: string } | null;
    cooler?: { id: string; coolerCode: string } | null;
    distributor?: { name: string; zipCode?: string | null } | null;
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
    packer: order.packer ? { id: order.packer.id, name: order.packer.name } : null,
    cooler: order.cooler ? { id: order.cooler.id, coolerCode: order.cooler.coolerCode } : null,
    distributor: order.distributor
      ? { name: order.distributor.name, zipCode: order.distributor.zipCode }
      : null,
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.product?.merchandisingName || '',
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
      frequency: item.frequency || 'one_time',
      sourceName: item.product?.item?.source?.name || null,
      sourceId: item.product?.item?.source?.id || null,
      categoryName: item.product?.item?.category?.name || null,
      itemCode: item.product?.item?.itemCode || null,
    })),
    users: (order.users || []).map((userLink) => ({
      id: userLink.user?.id || '',
      name: userLink.user?.name || '',
      email: userLink.user?.email || '',
      customerCode: userLink.user?.customerCode || null,
      role: userLink.role?.name || '',
      address: userLink.user?.address || null,
      aptUnit: userLink.user?.aptUnit || null,
      city: userLink.user?.city || null,
      state: userLink.user?.state || null,
      zipCode: userLink.user?.zipCode || null,
    })),
  };
}
