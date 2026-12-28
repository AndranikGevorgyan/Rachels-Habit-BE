import { db } from '../db/connection';
import { orders, distributors, orderItems, rejectedItems } from '../entities';
import { eq, inArray, desc, and, sql } from 'drizzle-orm';
import {
  ExpectedDelivery,
  IReceivingRepository,
} from '../interfaces/repositories/receiving.repository.interface';
import { DEFAULT_CALENDAR_WEEKS_BACK, getCalendarLookbackStart } from '../utils/date.util';

export class ReceivingRepository implements IReceivingRepository {
  async getExpectedDeliveries(
    weeksBack: number = DEFAULT_CALENDAR_WEEKS_BACK,
    referenceDate: Date = new Date(),
  ): Promise<ExpectedDelivery[]> {
    const lookbackStart = getCalendarLookbackStart(weeksBack, referenceDate);

    // Fetch unvalidated deliveries plus validated/delivered/archived distributor orders from the past 3 weeks
    const pendingOrders = await db.query.orders.findMany({
      where: (orders, { eq, inArray, notInArray, and, or, isNull }) =>
        and(
          eq(orders.type, 'distributor'),
          or(
            and(
              inArray(orders.status, ['requested', 'on_route', 'delivered']),
              isNull(orders.validatedAt),
            ),
            and(
              notInArray(orders.status, ['cancelled', 'return']),
              sql`COALESCE(${orders.deliveryDate}, ${orders.receivedAt}, ${orders.deliveredAt}) >= ${lookbackStart.toISOString()}::timestamptz`,
            ),
          ),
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
          contents: i.product?.item?.contents || 1,
          qtyPerUnit: i.product?.item?.contents || 1,
          unpackedQuantity: i.quantity * (i.product?.item?.contents || 1),
          quantityAfterUnpack: i.quantity * (i.product?.item?.contents || 1),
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
      quantity?: number;
      reasons?: string[];
      evidenceUrls?: string[];
      expirationDate?: string;
    }[],
    options?: {
      newTotalPrice?: number;
      rejectedItemsToInsert?: {
        orderId: string;
        productId: string;
        quantity: number;
        reasons: string[];
        evidenceUrls?: string[];
      }[];
    },
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const now = new Date();
      const orderUpdatePayload: Partial<typeof orders.$inferInsert> = {
        status: 'delivered',
        deliveredAt: now,
        receivedAt: now,
        validatedAt: now,
        updatedAt: now,
      };
      if (options?.newTotalPrice !== undefined) {
        orderUpdatePayload.totalPrice = options.newTotalPrice;
      }

      await tx.update(orders).set(orderUpdatePayload).where(eq(orders.id, orderId));

      for (const itemData of itemsData) {
        const itemUpdatePayload: Partial<typeof orderItems.$inferInsert> = {
          status: itemData.status,
          reasons: itemData.reasons || null,
          evidenceUrls: itemData.evidenceUrls || null,
          expirationDate: itemData.expirationDate ? new Date(itemData.expirationDate) : null,
        };
        if (itemData.quantity !== undefined) {
          itemUpdatePayload.quantity = itemData.quantity;
        }

        await tx
          .update(orderItems)
          .set(itemUpdatePayload)
          .where(
            and(eq(orderItems.orderId, orderId), eq(orderItems.productId, itemData.productId)),
          );
      }

      if (options?.rejectedItemsToInsert && options.rejectedItemsToInsert.length > 0) {
        const recordsToInsert = options.rejectedItemsToInsert.map((item) => ({
          ...item,
          reason: item.reasons?.[0] || null,
          evidenceUrl: item.evidenceUrls?.[0] || null,
        }));
        await tx.insert(rejectedItems).values(recordsToInsert);
      }
    });
  }
}
