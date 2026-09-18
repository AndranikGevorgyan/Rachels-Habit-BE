import { db } from '../db/connection';
import { orders, distributors, orderItems, rejectedItems } from '../entities';
import { receiveItemsStock } from '../helpers/stock.helper';
import { eq, inArray, desc } from 'drizzle-orm';
import {
  ExpectedDelivery,
  IReceivingRepository,
} from '../interfaces/repositories/receiving.repository.interface';

export class ReceivingRepository implements IReceivingRepository {
  async getExpectedDeliveries(): Promise<ExpectedDelivery[]> {
    // Fetch all pending distributor orders
    const pendingOrders = await db.query.orders.findMany({
      where: (orders, { eq, inArray, and }) =>
        and(eq(orders.type, 'distributor'), inArray(orders.status, ['requested', 'on_route'])),
      with: {
        items: {
          with: {
            product: true,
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
          product: { name: i.product.merchandisingName },
        })),
      });
    }

    return Array.from(grouped.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
  }

  async markOrderReceived(
    orderId: string,
    acceptedProductIds: string[],
    rejectedItemsData: {
      productId: string;
      quantity: number;
      reason: string;
      evidenceUrl?: string;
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

      // Add accepted items to inventory
      if (acceptedProductIds.length > 0) {
        const acceptedOrderItems = await tx
          .select({ productId: orderItems.productId, quantity: orderItems.quantity })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId));

        const acceptedItems = acceptedOrderItems.filter((oi) =>
          acceptedProductIds.includes(oi.productId),
        );

        if (acceptedItems.length > 0) {
          await receiveItemsStock(tx, acceptedItems);
        }
      }

      // If any rejections, insert them
      if (rejectedItemsData.length > 0) {
        await tx.insert(rejectedItems).values(
          rejectedItemsData.map((ri) => ({
            orderId,
            productId: ri.productId,
            quantity: ri.quantity,
            reason: ri.reason,
            evidenceUrl: ri.evidenceUrl,
          })),
        );
      }
    });
  }
}
