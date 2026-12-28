import { Order, OrderWithDetails } from '../entities';
import { calculateStandardTaxCents, getOrderCutoffDate } from '../helpers/order.helper';
import { resolveItemPackedQuantity } from '../helpers/stock.helper';
import { calculateExpectedDistributorDeliveryDate } from '../utils/date.util';

export function mapRelationalOrderToDetails(
  order: Order & {
    items: {
      productId: string;
      quantity: number;
      price: number;
      cost: number;
      frequency?: 'one_time' | 'weekly';
      status?: 'accepted' | 'rejected' | null;
      reasons?: string[] | null;
      evidenceUrls?: string[] | null;
      expirationDate?: Date | null;
      product: {
        merchandisingName?: string | null;
        item?: {
          id?: string;
          itemCode?: string | null;
          merchandisingName?: string | null;
          merchandiseWeight?: string | null;
          singleItemUnit?: string | null;
          buyingUnit?: string | null;
          contents?: number | null;
          source?: { id: string; name: string } | null;
          category?: { id?: string; name: string; position?: number } | null;
          subcategory?: { id?: string; name: string; position?: number } | null;
          inventory?: {
            id: string;
            location?: string | null;
            quantity: number;
            expirationDate?: Date | null;
            status: string;
          }[];
        } | null;
      };
      coolerId?: string | null;
      inventoryRecordId?: string | null;
      packed?: boolean;
      packedQuantity?: number | null;
      picks?: { inventoryRecordId: string; location: string; quantity: number }[] | null;
      preOrderInformation?: string | null;
      cooler?: { id: string; coolerCode: string } | null;
      inventoryRecord?: { id: string } | null;
    }[];
    users: {
      user: {
        id: string;
        name: string;
        email: string;
        userCode?: string | null;
        address?: string | null;
        aptUnit?: string | null;
        city?: string | null;
        state?: string | null;
        zipCode?: string | null;
      };
      role: { name: string };
    }[];
    packer?: { id: string; name: string; packerCode?: string | null } | null;
    cooler?: { id: string; coolerCode: string } | null;
    distributor?: {
      name: string;
      distributorCode?: string | null;
      zipCode?: string | null;
      deliverySchedule?: unknown;
    } | null;
  },
): OrderWithDetails {
  const resolvedTax =
    order.tax ??
    calculateStandardTaxCents(
      order.totalPrice,
      order.type === 'distributor' ? 'distributor' : 'standard',
    );
  return {
    id: order.id,
    orderCode: order.orderCode,
    orderNumber: order.orderNumber,
    type: order.type,
    distributorId: order.distributorId,
    communicationChannel: order.communicationChannel,
    status: order.status,
    totalPrice: order.totalPrice,
    subtotal: order.totalPrice,
    tax: resolvedTax,
    deliveryFee: order.deliveryFee,
    grandTotal: order.totalPrice + resolvedTax + (order.deliveryFee || 0),
    deliveryDate: (() => {
      const raw = order.deliveryDate || order.receivedAt || order.deliveredAt || order.createdAt;
      return raw ? new Date(`${new Date(raw).toISOString().split('T')[0]}T12:00:00.000Z`) : raw;
    })(),
    customerDeliveryDate: (() => {
      const raw = order.deliveryDate || order.receivedAt || order.deliveredAt || order.createdAt;
      return raw ? new Date(`${new Date(raw).toISOString().split('T')[0]}T12:00:00.000Z`) : raw;
    })(),
    distributorDeliveryDate:
      order.type === 'distributor'
        ? order.deliveredAt ||
          order.receivedAt ||
          calculateExpectedDistributorDeliveryDate(
            order.distributor?.deliverySchedule,
            order.deliveryDate,
          ) ||
          order.deliveryDate ||
          order.createdAt
        : null,
    orderCutoffDate: getOrderCutoffDate(
      order.deliveryDate || order.receivedAt || order.deliveredAt || order.createdAt,
    ),
    paymentStatus: order.paymentStatus,
    stripePaymentIntentId: order.stripePaymentIntentId,
    deliveryCode: order.deliveryCode,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    quickbooksInvoiceId: order.quickbooksInvoiceId,
    packerId: order.packerId,
    coolerId: order.coolerId,
    coolerCode: order.cooler?.coolerCode ?? null,
    packingNotes: order.packingNotes ?? null,
    customerNotes: order.customerNotes ?? null,
    deliveryNotes: order.customerNotes ?? null,
    packingStartedAt: order.packingStartedAt,
    coolerReadyAt: order.coolerReadyAt,
    loadedAt: order.loadedAt,
    onRouteAt: order.onRouteAt,
    receivedAt: order.receivedAt,
    validatedAt: order.validatedAt,
    unavailableItems: Array.isArray(order.unavailableItems) ? order.unavailableItems : [],
    hasUnavailableItems: Array.isArray(order.unavailableItems) && order.unavailableItems.length > 0,
    packer: order.packer
      ? { id: order.packer.id, name: order.packer.name, packerCode: order.packer.packerCode }
      : null,
    cooler: order.cooler ? { id: order.cooler.id, coolerCode: order.cooler.coolerCode } : null,
    coolers: Array.from(
      new Map([
        ...(order.cooler
          ? [
              [
                order.cooler.id,
                { id: order.cooler.id, coolerCode: order.cooler.coolerCode },
              ] as const,
            ]
          : []),
        ...(order.items || [])
          .filter((item) => item.cooler)
          .map(
            (item) =>
              [
                item.cooler!.id,
                { id: item.cooler!.id, coolerCode: item.cooler!.coolerCode },
              ] as const,
          ),
      ]).values(),
    ),
    code: order.orderCode || '',
    deliveredAt:
      order.deliveredAt ||
      order.receivedAt ||
      (order.status === 'delivered' ? order.updatedAt : null),
    coolerPickedUpAt: order.coolerPickedUpAt,
    returnedAt: order.returnedAt,
    cancelledAt: order.cancelledAt,
    archivedAt: order.archivedAt,
    distributor: order.distributor
      ? {
          name: order.distributor.name,
          distributorCode: order.distributor.distributorCode,
          zipCode: order.distributor.zipCode,
          deliverySchedule: order.distributor.deliverySchedule,
        }
      : null,
    items: (order.items || [])
      .map((item) => {
        const inStockInventory = (item.product?.item?.inventory || [])
          .filter((inv) => inv.status === 'in_stock' && inv.quantity > 0)
          .sort((a, b) => {
            if (a.expirationDate && b.expirationDate) {
              return new Date(a.expirationDate).getTime() - new Date(b.expirationDate).getTime();
            }
            if (a.expirationDate) return -1;
            if (b.expirationDate) return 1;
            return (a.location || '').localeCompare(b.location || '');
          });

        const availableLocations = inStockInventory.map((inv) => ({
          id: inv.id,
          location: inv.location || 'Unknown',
          quantity: inv.quantity,
          expirationDate: inv.expirationDate || null,
        }));

        const totalAvailableQuantity = availableLocations.reduce(
          (sum, loc) => sum + loc.quantity,
          0,
        );

        const contents = item.product?.item?.contents || 1;
        const unpackedQuantity = item.quantity * contents;

        return {
          productId: item.productId,
          name: item.product?.merchandisingName || item.product?.item?.merchandisingName || '',
          merchandisingName:
            item.product?.merchandisingName || item.product?.item?.merchandisingName || null,
          merchandiseWeight: item.product?.item?.merchandiseWeight || '',
          totalCaseWeight: item.product?.item?.merchandiseWeight || '',
          total_case_weight: item.product?.item?.merchandiseWeight || '',
          quantity: item.quantity,
          contents,
          qtyPerUnit: contents,
          unpackedQuantity,
          quantityAfterUnpack: unpackedQuantity,
          price: item.price,
          cost: item.cost,
          frequency: item.frequency || 'one_time',
          unit: item.product?.item?.singleItemUnit || item.product?.item?.buyingUnit || null,
          buyingUnit: item.product?.item?.buyingUnit || null,
          singleItemUnit: item.product?.item?.singleItemUnit || null,
          sourceName: item.product?.item?.source?.name || null,
          sourceId: item.product?.item?.source?.id || null,
          categoryId: item.product?.item?.category?.id || null,
          categoryName: item.product?.item?.category?.name || null,
          categoryPosition: item.product?.item?.category?.position ?? null,
          subcategoryId: item.product?.item?.subcategory?.id || null,
          subcategoryName: item.product?.item?.subcategory?.name || null,
          subcategoryPosition: item.product?.item?.subcategory?.position ?? null,
          itemCode: item.product?.item?.itemCode || null,
          itemId: item.product?.item?.id || null,
          status: item.status || null,
          reasons: item.reasons || null,
          evidenceUrls: item.evidenceUrls || null,
          expirationDate: item.expirationDate || null,
          coolerId: item.coolerId || null,
          inventoryRecordId: item.inventoryRecordId || null,
          packed: item.packed || false,
          packedQuantity: resolveItemPackedQuantity(item),
          picks: item.picks || null,
          preOrderInformation: item.preOrderInformation || null,
          availableLocations,
          totalAvailableQuantity,
        };
      })
      .sort((a, b) => {
        const catPosA = a.categoryPosition ?? 999999;
        const catPosB = b.categoryPosition ?? 999999;
        if (catPosA !== catPosB) return catPosA - catPosB;

        const subPosA = a.subcategoryPosition ?? 999999;
        const subPosB = b.subcategoryPosition ?? 999999;
        if (subPosA !== subPosB) return subPosA - subPosB;

        return (a.merchandisingName || a.name || '').localeCompare(
          b.merchandisingName || b.name || '',
        );
      }),
    users: (order.users || []).map((userLink) => ({
      id: userLink.user?.id || '',
      name: userLink.user?.name || '',
      email: userLink.user?.email || '',
      userCode: userLink.user?.userCode || null,
      role: userLink.role?.name || '',
      address: userLink.user?.address || null,
      aptUnit: userLink.user?.aptUnit || null,
      city: userLink.user?.city || null,
      state: userLink.user?.state || null,
      zipCode: userLink.user?.zipCode || null,
    })),
    customer: (() => {
      const customerLink = (order.users || []).find((u) => u.role?.name === 'customer');
      if (!customerLink || !customerLink.user) return null;
      return {
        id: customerLink.user.id,
        customerCode: customerLink.user.userCode,
        name: customerLink.user.name,
        firstName: customerLink.user.name?.split(' ')[0] || '',
        lastName: customerLink.user.name?.split(' ').slice(1).join(' ') || '',
        email: customerLink.user.email,
        address: customerLink.user.address,
        aptUnit: customerLink.user.aptUnit,
        city: customerLink.user.city,
        state: customerLink.user.state,
        zipCode: customerLink.user.zipCode,
      };
    })(),
  };
}
