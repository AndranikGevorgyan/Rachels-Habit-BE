import { db } from '../db/connection';
import { orders, distributors, orderItems, rejectedItems } from '../entities';
import { eq, inArray, desc, and } from 'drizzle-orm';
import {
  ExpectedDelivery,
  IReceivingRepository,
} from '../interfaces/repositories/receiving.repository.interface';

export class ReceivingRepository implements IReceivingRepository {
  async getExpectedDeliveries(): Promise<ExpectedDelivery[]> {
    // Fetch all pending distributor orders
    const pendingOrders = await db.query.orders.findMany({
      where: (orders, { eq, inArray, and, isNull }) =>
        and(
          eq(orders.type, 'distributor'),
          inArray(orders.status, ['requested', 'on_route', 'delivered']),
          isNull(orders.validatedAt),
        ),
      with: {
        items: {
          with: {
            product: {
              with: {
                item: {
                  with: {
                    source: true,
                    category: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [desc(orders.deliveryDate)],
    });

    const distributorIds = pendingOrders
      .map((o) => o.distributorId)
      .filter((id): id is string => id !== null);

    let allDistributors: { id: string; name: string }[] = [];
    if (distributorIds.length > 0) {
      allDistributors = await db
        .select({ id: distributors.id, name: distributors.name })
        .from(distributors)
        .where(inArray(distributors.id, distributorIds));
    }

    const distMap = new Map(allDistributors.map((d) => [d.id, { name: d.name }]));

    const grouped = new Map<string, ExpectedDelivery>();

    for (const order of pendingOrders) {
      const dateKey = order.deliveryDate.toISOString().split('T')[0];
      if (!grouped.has(dateKey)) {
        grouped.set(dateKey, { date: order.deliveryDate, orders: [] });
      }

      const dist = order.distributorId ? distMap.get(order.distributorId) || null : null;

      grouped.get(dateKey)!.orders.push({
        ...order,
        distributor: dist,
        items: order.items.map((i) => ({
          ...i,
          itemId: i.product?.item?.id || i.product?.itemId || null,
          product: {
            id: i.product?.id,
            name: i.product?.merchandisingName || '',
            itemId: i.product?.item?.id || i.product?.itemId || null,
          },
          unit: i.product?.item?.singleItemUnit || i.product?.item?.buyingUnit || null,
          buyingUnit: i.product?.item?.buyingUnit || null,
          singleItemUnit: i.product?.item?.singleItemUnit || null,
          sourceName: i.product?.item?.source?.name || null,
          sourceId: i.product?.item?.source?.id || null,
          categoryName: i.product?.item?.category?.name || null,
          itemCode: i.product?.item?.itemCode || null,
        })),
      });
    }

    return Array.from(grouped.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
  }

  async markOrderReceived(
    orderId: string,
    itemsData: {
      productId: string;
      status: 'accepted' | 'rejected';
      reasons?: string[];
      evidenceUrls?: string[];
      expirationDate?: string;
    }[],
  ): Promise<void> {
    await db.transaction(async (tx) => {
      // Update order status
      await tx
        .update(orders)
        .set({
          status: 'delivered',
          receivedAt: new Date(),
          validatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId));

      const acceptedItemsForStock: {
        productId: string;
        quantity: number;
        expirationDate?: string;
      }[] = [];
      const rejectedItemsDataToInsert: {
        orderId: string;
        productId: string;
        quantity: number;
        reasons: string[];
        evidenceUrls?: string[];
      }[] = [];

      // Fetch all order items for this order to get their quantities and prices
      const existingOrderItems = await tx
        .select({
          productId: orderItems.productId,
          quantity: orderItems.quantity,
          price: orderItems.price,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));

      let priceDeduction = 0;

      for (const itemData of itemsData) {
        const orderItem = existingOrderItems.find((oi) => oi.productId === itemData.productId);
        if (!orderItem) continue;

        // Update the order_items table with validation fields
        await tx
          .update(orderItems)
          .set({
            status: itemData.status,
            reasons: itemData.reasons || null,
            evidenceUrls: itemData.evidenceUrls || null,
            expirationDate: itemData.expirationDate ? new Date(itemData.expirationDate) : null,
          })
          .where(
            and(eq(orderItems.orderId, orderId), eq(orderItems.productId, itemData.productId)),
          );

        if (itemData.status === 'accepted') {
          acceptedItemsForStock.push({
            productId: itemData.productId,
            quantity: orderItem.quantity,
            expirationDate: itemData.expirationDate,
          });
        } else {
          rejectedItemsDataToInsert.push({
            orderId,
            productId: itemData.productId,
            quantity: orderItem.quantity,
            reasons: itemData.reasons || [],
            evidenceUrls: itemData.evidenceUrls || [],
          });

          priceDeduction += orderItem.price * orderItem.quantity;
        }
      }

      if (priceDeduction > 0) {
        const [currentOrder] = await tx
          .select({ totalPrice: orders.totalPrice })
          .from(orders)
          .where(eq(orders.id, orderId))
          .limit(1);
        if (currentOrder) {
          const newTotal = Math.max(0, currentOrder.totalPrice - priceDeduction);
          await tx.update(orders).set({ totalPrice: newTotal }).where(eq(orders.id, orderId));
        }
      }

      // Note: We no longer add accepted items directly to inventory here.
      // This is now handled when the user calls POST /inventory/store after picking locations.

      // If any rejections, insert them into rejected_items table as well (for backward compatibility if needed)
      if (rejectedItemsDataToInsert.length > 0) {
        await tx.insert(rejectedItems).values(rejectedItemsDataToInsert);
      }
    });
  }
}
