import { db } from '../db/connection';
import {
  orders,
  orderItems,
  orderUsers,
  productCategories,
  categories,
  OrderWithDetails,
} from '../entities';
import { eq, and, sql, inArray } from 'drizzle-orm';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { adjustStockForStatusChange, returnItemsStock } from '../helpers/stock.helper';
import { verifyAndProcessOrderItems } from '../helpers/order.helper';
import { mapRelationalOrderToDetails } from '../mappers/order.mapper';

export class OrderRepository implements IOrderRepository {
  async create(
    orderData: {
      type: 'standard' | 'distributor';
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
    orderUserLinks: { userId: string; roleId: string }[],
  ): Promise<OrderWithDetails> {
    const orderId = await db.transaction(async (tx) => {
      const { totalPrice, deliveryFee, verifiedItems } = await verifyAndProcessOrderItems(
        tx,
        items,
        orderData.type,
        true,
      );

      const [newOrder] = await tx
        .insert(orders)
        .values({
          type: orderData.type,
          distributorId: orderData.distributorId,
          communicationChannel: orderData.communicationChannel,
          deliveryDate: orderData.deliveryDate,
          stripePaymentIntentId: orderData.stripePaymentIntentId,
          totalPrice,
          deliveryFee,
          status: 'requested',
          paymentStatus: 'unpaid',
        })
        .returning();

      for (const item of verifiedItems) {
        await tx.insert(orderItems).values({
          orderId: newOrder.id,
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          cost: item.cost,
          frequency: item.frequency,
        });
      }

      for (const ou of orderUserLinks) {
        await tx.insert(orderUsers).values({
          orderId: newOrder.id,
          userId: ou.userId,
          roleId: ou.roleId,
        });
      }
      return newOrder.id;
    });

    return (await this.findById(orderId)) as OrderWithDetails;
  }

  async updatePaymentStatusByIntentId(intentId: string, status: 'paid' | 'failed'): Promise<void> {
    await db
      .update(orders)
      .set({ paymentStatus: status, updatedAt: new Date() })
      .where(eq(orders.stripePaymentIntentId, intentId));
  }

  async updateStripeIntentId(orderId: string, intentId: string): Promise<void> {
    await db
      .update(orders)
      .set({ stripePaymentIntentId: intentId, updatedAt: new Date() })
      .where(eq(orders.id, orderId));
  }

  async updateQuickbooksInvoiceId(orderId: string, invoiceId: string): Promise<void> {
    await db
      .update(orders)
      .set({ quickbooksInvoiceId: invoiceId, updatedAt: new Date() })
      .where(eq(orders.id, orderId));
  }

  async findAll(filter: {
    userId?: string;
    type?: 'standard' | 'distributor';
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
    deliveryDate?: string;
  }): Promise<{ data: OrderWithDetails[]; total: number }> {
    const { page = 1, limit = 10 } = filter;
    const conditions = [];

    if (filter.type) {
      conditions.push(eq(orders.type, filter.type));
    }

    if (filter.status) {
      conditions.push(
        eq(
          orders.status,
          filter.status as
            | 'requested'
            | 'packing'
            | 'on_route'
            | 'delivered'
            | 'cooler_pickup'
            | 'return'
            | 'cancelled'
            | 'archived',
        ),
      );
    }

    if (filter.deliveryDate) {
      conditions.push(eq(orders.deliveryDate, new Date(filter.deliveryDate)));
    }

    if (filter.category) {
      const matchingOrders = await db
        .select({ id: orderItems.orderId })
        .from(orderItems)
        .innerJoin(productCategories, eq(productCategories.productId, orderItems.productId))
        .innerJoin(categories, eq(categories.id, productCategories.categoryId))
        .where(eq(categories.name, filter.category));

      const orderIds = matchingOrders.map((r) => r.id);
      if (orderIds.length > 0) {
        conditions.push(inArray(orders.id, orderIds));
      } else {
        return { data: [], total: 0 };
      }
    }

    if (filter.userId) {
      const relatedOrders = await db
        .select({ orderId: orderUsers.orderId })
        .from(orderUsers)
        .where(eq(orderUsers.userId, filter.userId));
      const orderIds = relatedOrders.map((r) => r.orderId);
      if (orderIds.length > 0) {
        conditions.push(inArray(orders.id, orderIds));
      } else {
        return { data: [], total: 0 };
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let countQuery = db
      .select({ count: sql<number>`COUNT(DISTINCT ${orders.id})` })
      .from(orders)
      .$dynamic();

    if (whereClause) {
      countQuery = countQuery.where(whereClause);
    }

    const [totalRes] = await countQuery;
    const total = Number(totalRes?.count || 0);

    const rawOrders = await db.query.orders.findMany({
      where: whereClause,
      limit: limit,
      offset: (page - 1) * limit,
      orderBy: [sql`${orders.createdAt} DESC`],
      with: {
        items: {
          with: { product: true },
        },
        users: {
          with: { user: true, role: true },
        },
      },
    });

    const data = rawOrders.map((o) =>
      mapRelationalOrderToDetails(
        o as unknown as Parameters<typeof mapRelationalOrderToDetails>[0],
      ),
    );

    return { data, total };
  }

  async findById(orderId: string): Promise<OrderWithDetails | null> {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, orderId),
      with: {
        items: {
          with: { product: true },
        },
        users: {
          with: { user: true, role: true },
        },
      },
    });

    if (!order) return null;
    return mapRelationalOrderToDetails(
      order as unknown as Parameters<typeof mapRelationalOrderToDetails>[0],
    );
  }
  async findByIdOrThrow(orderId: string): Promise<OrderWithDetails> {
    const record = await this.findById(orderId);
    if (!record) throw new NotFoundError(`Record with ID ${orderId} not found`);
    return record;
  }


  async update(
    orderId: string,
    updateData: {
      status?:
        | 'requested'
        | 'packing'
        | 'on_route'
        | 'delivered'
        | 'cooler_pickup'
        | 'return'
        | 'cancelled'
        | 'archived';
      packerId?: string;
      coolerId?: string;
      packingStartedAt?: Date;
      coolerReadyAt?: Date;
      loadedAt?: Date;
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null> {
    await db.transaction(async (tx) => {
      const existingOrder = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .then((r) => r[0]);

      if (!existingOrder) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      const statusChanged =
        updateData.status !== undefined && existingOrder.status !== updateData.status;

      if (statusChanged) {
        const itemsList = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));

        await adjustStockForStatusChange(
          tx,
          existingOrder.type,
          existingOrder.status,
          updateData.status!,
          itemsList,
        );
      }

      await tx
        .update(orders)
        .set({
          ...updateData,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId));

      if (updateData.status && updatedById && updatedByRoleId) {
        await tx
          .insert(orderUsers)
          .values({
            orderId,
            userId: updatedById,
            roleId: updatedByRoleId,
          })
          .onConflictDoNothing();
      }
    });

    return this.findById(orderId);
  }

  async edit(
    orderId: string,
    updateData: {
      communicationChannel?: 'quickbooks';
      status?:
        | 'requested'
        | 'packing'
        | 'on_route'
        | 'delivered'
        | 'cooler_pickup'
        | 'return'
        | 'cancelled'
        | 'archived';
      items?: { productId: string; quantity: number }[];
      orderUserLinks?: { userId: string; roleId: string }[];
    },
    updatedById: string,
    updatedByRoleId: string,
  ): Promise<OrderWithDetails | null> {
    await db.transaction(async (tx) => {
      const order = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .then((r) => r[0]);
      if (!order) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      if (order.status === 'delivered') {
        throw new BadRequestError('Delivered distributor orders cannot be edited');
      }

      const fieldsToUpdate: Partial<typeof orders.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (updateData.communicationChannel !== undefined) {
        fieldsToUpdate.communicationChannel = updateData.communicationChannel;
      }
      if (updateData.status !== undefined) {
        fieldsToUpdate.status = updateData.status;
      }

      let verifiedItems: {
        productId: string;
        name: string;
        quantity: number;
        price: number;
        cost: number;
        frequency: 'one_time' | 'weekly';
      }[] = [];
      if (updateData.items !== undefined) {
        const deductStock = order.type === 'standard' && order.status !== 'cancelled';
        const result = await verifyAndProcessOrderItems(
          tx,
          updateData.items,
          order.type,
          deductStock,
        );
        verifiedItems = result.verifiedItems;
        const totalPrice = result.totalPrice;
        const deliveryFee = result.deliveryFee;

        await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));

        for (const item of verifiedItems) {
          await tx.insert(orderItems).values({
            orderId,
            productId: item.productId,
            quantity: item.quantity,
            price: item.price,
            cost: item.cost,
            frequency: item.frequency,
          });
        }

        fieldsToUpdate.totalPrice = totalPrice;
        fieldsToUpdate.deliveryFee = deliveryFee;
      }

      fieldsToUpdate.updatedAt = new Date();
      await tx.update(orders).set(fieldsToUpdate).where(eq(orders.id, orderId));

      if (updateData.status === 'delivered' && (order.status as string) !== 'delivered') {
        const finalItems =
          updateData.items !== undefined
            ? verifiedItems
            : await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
        await returnItemsStock(tx, finalItems);
      }

      if (updateData.orderUserLinks) {
        for (const link of updateData.orderUserLinks) {
          await tx
            .delete(orderUsers)
            .where(and(eq(orderUsers.orderId, orderId), eq(orderUsers.roleId, link.roleId)));

          await tx.insert(orderUsers).values({
            orderId,
            userId: link.userId,
            roleId: link.roleId,
          });
        }
      }

      await tx
        .insert(orderUsers)
        .values({
          orderId,
          userId: updatedById,
          roleId: updatedByRoleId,
        })
        .onConflictDoNothing();
    });

    return this.findById(orderId);
  }

  async archiveOldOrders(daysOld: number): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await db
      .update(orders)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(
        and(
          inArray(orders.status, ['delivered', 'cooler_pickup', 'return', 'cancelled']),
          sql`${orders.updatedAt} < ${cutoffDate.toISOString()}`,
        ),
      )
      .returning({ id: orders.id });

    return result.length;
  }

  async findActiveWeeklySubscriptions(): Promise<
    {
      userId: string;
      distributorId: string | null;
      type: 'standard' | 'distributor';
      communicationChannel: 'quickbooks' | null;
      items: { productId: string; quantity: number }[];
    }[]
  > {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 14); // Only look at orders from last 14 days

    const recentOrders = await db.query.orders.findMany({
      where: and(
        sql`${orders.createdAt} > ${cutoffDate.toISOString()}`,
        sql`${orders.status} != 'cancelled'`
      ),
      with: {
        items: {
          where: eq(orderItems.frequency, 'weekly'),
        },
        users: {
          with: { role: true },
        },
      },
      orderBy: [sql`${orders.createdAt} DESC`],
    });

    const subsMap = new Map<
      string,
      {
        userId: string;
        distributorId: string | null;
        type: 'standard' | 'distributor';
        communicationChannel: 'quickbooks' | null;
        itemsMap: Map<string, { productId: string; quantity: number }>;
      }
    >();

    for (const order of recentOrders) {
      if (order.items.length === 0) continue;

      // Find primary user (customer or the one who placed it)
      const primaryUserLink =
        order.users.find((u) => u.role?.name === 'customer') || order.users[0];
      
      if (!primaryUserLink) continue;

      const userId = primaryUserLink.userId;
      const key = order.type === 'distributor' ? `dist-${order.distributorId}` : `user-${userId}`;

      if (!subsMap.has(key)) {
        subsMap.set(key, {
          userId,
          distributorId: order.distributorId,
          type: order.type,
          communicationChannel: order.communicationChannel as 'quickbooks' | null,
          itemsMap: new Map(),
        });
      }

      const sub = subsMap.get(key)!;
      for (const item of order.items) {
        if (!sub.itemsMap.has(item.productId)) {
          sub.itemsMap.set(item.productId, {
            productId: item.productId,
            quantity: item.quantity,
          });
        }
      }
    }

    return Array.from(subsMap.values()).map((sub) => ({
      userId: sub.userId,
      distributorId: sub.distributorId,
      type: sub.type,
      communicationChannel: sub.communicationChannel,
      items: Array.from(sub.itemsMap.values()),
    }));
  }
}
