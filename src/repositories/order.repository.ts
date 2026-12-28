import { db, Transaction } from '../db/connection';
import {
  orders,
  orderItems,
  orderUsers,
  productCategories,
  categories,
  OrderUnavailableItem,
  OrderWithDetails,
  inventory,
  users,
  products,
  items,
  distributors,
} from '../entities';
import {
  eq,
  and,
  or,
  isNull,
  sql,
  inArray,
  notInArray,
  isNotNull,
  gte,
  lte,
  ne,
  ilike,
  gt,
} from 'drizzle-orm';
import { restoreOrderItemPicks } from '../helpers/stock.helper';
import { NotFoundError } from '../shared/errors/app-error';

import {
  IOrderRepository,
  DistributorDemandItem,
} from '../interfaces/repositories/order.repository.interface';

import { mapRelationalOrderToDetails } from '../mappers/order.mapper';
import { OrderStatus } from '../shared/constants';
import {
  DEFAULT_CALENDAR_WEEKS_BACK,
  getCalendarLookbackStart,
  getRecentWeeklyWednesdayDates,
} from '../utils/date.util';

type OrderDetailWithConfig = NonNullable<Parameters<typeof db.query.orders.findFirst>[0]>['with'];

const ORDER_DETAIL_WITH: OrderDetailWithConfig = {
  items: {
    with: {
      product: {
        with: {
          item: {
            with: {
              source: true,
              category: true,
              subcategory: true,
              inventory: {
                where: (inv, { eq, gt, and }) =>
                  and(eq(inv.status, 'in_stock'), gt(inv.quantity, 0)),
              },
            },
          },
        },
      },
      cooler: true,
      inventoryRecord: true,
    },
  },
  users: { with: { user: true, role: true } },
  packer: true,
  cooler: true,
  distributor: true,
};

export class OrderRepository implements IOrderRepository {
  async create(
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
  ): Promise<OrderWithDetails> {
    const runInTx = async (dbClient: Transaction): Promise<OrderWithDetails> => {
      const [newOrder] = await dbClient
        .insert(orders)
        .values({
          orderCode: orderData.orderCode,
          type: orderData.type,
          distributorId: orderData.distributorId,
          communicationChannel: orderData.communicationChannel,
          deliveryDate: orderData.deliveryDate,
          stripePaymentIntentId: orderData.stripePaymentIntentId,
          totalPrice: orderData.totalPrice || 0,
          tax: orderData.tax || 0,
          deliveryFee: orderData.deliveryFee || 0,
          deliveryCode: orderData.deliveryCode,
          packingNotes: orderData.packingNotes,
          customerNotes: orderData.customerNotes,
          unavailableItems: orderData.unavailableItems || [],
          status: 'requested',
          paymentStatus: 'unpaid',
        })
        .returning();

      if (items.length > 0) {
        await dbClient.insert(orderItems).values(
          items.map((item) => ({
            orderId: newOrder.id,
            productId: item.productId,
            quantity: item.quantity,
            price: item.price || 0,
            cost: item.cost || 0,
            frequency: item.frequency || 'one_time',
            preOrderInformation: item.preOrderInformation || null,
          })),
        );
      }

      if (orderUserLinks.length > 0) {
        await dbClient
          .insert(orderUsers)
          .values(
            orderUserLinks.map((ou) => ({
              orderId: newOrder.id,
              userId: ou.userId,
              roleId: ou.roleId,
            })),
          )
          .onConflictDoNothing();
      }

      // Use dbClient (tx if available) to fetch the created record so we don't hang/miss data in transaction
      const order = await dbClient.query.orders.findFirst({
        where: eq(orders.id, newOrder.id),
        with: ORDER_DETAIL_WITH,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return mapRelationalOrderToDetails(order as any);
    };

    if (tx) {
      return runInTx(tx);
    }
    return db.transaction(runInTx);
  }

  async updatePaymentStatusByIntentId(
    intentId: string,
    status: 'paid' | 'failed' | 'refunded' | 'cancelled',
  ): Promise<void> {
    const updatePayload: Partial<typeof orders.$inferInsert> = {
      paymentStatus: status,
      updatedAt: new Date(),
    };
    if (status === 'failed') {
      updatePayload.status = 'cancelled';
      updatePayload.cancelledAt = new Date();
    } else if (status === 'paid') {
      // If the order was previously marked cancelled due to payment failure, restore it to active
      const [existing] = await db
        .select({ status: orders.status })
        .from(orders)
        .where(eq(orders.stripePaymentIntentId, intentId))
        .limit(1);

      if (existing && existing.status === 'cancelled') {
        updatePayload.status = 'requested';
        updatePayload.cancelledAt = null;
      }
    }
    await db.update(orders).set(updatePayload).where(eq(orders.stripePaymentIntentId, intentId));
  }

  async updateStripeIntentId(orderId: string, intentId: string, tx?: Transaction): Promise<void> {
    const dbClient = tx || db;
    await dbClient
      .update(orders)
      .set({ stripePaymentIntentId: intentId, updatedAt: new Date() })
      .where(eq(orders.id, orderId));
  }

  async updateQuickbooksInvoiceId(
    orderId: string,
    invoiceId: string,
    tx?: Transaction,
  ): Promise<void> {
    const dbClient = tx || db;
    await dbClient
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
  }): Promise<{ data: OrderWithDetails[]; total: number }> {
    const { page = 1, limit = 100 } = filter;
    const conditions = [];

    if (filter.type) {
      conditions.push(eq(orders.type, filter.type));
    }

    if (filter.status) {
      conditions.push(eq(orders.status, filter.status as OrderStatus));
    } else {
      conditions.push(ne(orders.status, 'cancelled'));
    }

    if (filter.packerId) {
      conditions.push(eq(orders.packerId, filter.packerId));
    }

    if (filter.active) {
      conditions.push(
        inArray(orders.status, ['requested', 'packing', 'cooler_ready', 'loaded', 'on_route']),
      );
    }

    if (filter.orderCode) {
      conditions.push(ilike(orders.orderCode, `%${filter.orderCode.trim()}%`));
    }

    if (filter.deliveryCode) {
      conditions.push(ilike(orders.deliveryCode, `%${filter.deliveryCode.trim()}%`));
    }

    const effectiveCustomerCode = filter.customerCode || filter.userCode;
    if (effectiveCustomerCode) {
      const matchingUsers = await db
        .select({ orderId: orderUsers.orderId })
        .from(orderUsers)
        .innerJoin(users, eq(orderUsers.userId, users.id))
        .where(ilike(users.userCode, `%${effectiveCustomerCode.trim()}%`));
      const ids = matchingUsers.map((m) => m.orderId);
      if (ids.length > 0) {
        conditions.push(inArray(orders.id, ids));
      } else {
        return { data: [], total: 0 };
      }
    }

    if (filter.itemCode) {
      const matchingItems = await db
        .select({ orderId: orderItems.orderId })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .innerJoin(items, eq(products.itemId, items.id))
        .where(ilike(items.itemCode, `%${filter.itemCode.trim()}%`));
      const ids = matchingItems.map((m) => m.orderId);
      if (ids.length > 0) {
        conditions.push(inArray(orders.id, ids));
      } else {
        return { data: [], total: 0 };
      }
    }

    if (filter.distributorCode) {
      const matchingDist = await db
        .select({ id: orders.id })
        .from(orders)
        .innerJoin(distributors, eq(orders.distributorId, distributors.id))
        .where(ilike(distributors.distributorCode, `%${filter.distributorCode.trim()}%`));
      const ids = matchingDist.map((m) => m.id);
      if (ids.length > 0) {
        conditions.push(inArray(orders.id, ids));
      } else {
        return { data: [], total: 0 };
      }
    }

    if (filter.search) {
      const searchPattern = `%${filter.search.trim()}%`;

      // 1. Linked customer: name, email, phoneNumber, userCode (customerCode)
      const matchingUsers = await db
        .select({ orderId: orderUsers.orderId })
        .from(orderUsers)
        .innerJoin(users, eq(orderUsers.userId, users.id))
        .where(
          or(
            ilike(users.name, searchPattern),
            ilike(users.email, searchPattern),
            ilike(users.phoneNumber, searchPattern),
            ilike(users.userCode, searchPattern),
          ),
        );
      const userOrderIds = matchingUsers.map((m) => m.orderId);

      // 2. Linked items/products: item name, itemCode, merchandisingName, productId
      const matchingItems = await db
        .select({ orderId: orderItems.orderId })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .innerJoin(items, eq(products.itemId, items.id))
        .where(
          or(
            ilike(items.name, searchPattern),
            ilike(items.itemCode, searchPattern),
            ilike(products.merchandisingName, searchPattern),
            ilike(products.productId, searchPattern),
          ),
        );
      const itemOrderIds = matchingItems.map((m) => m.orderId);

      // 3. Linked distributor: distributor name or distributorCode
      const matchingDistributors = await db
        .select({ id: orders.id })
        .from(orders)
        .innerJoin(distributors, eq(orders.distributorId, distributors.id))
        .where(
          or(
            ilike(distributors.name, searchPattern),
            ilike(distributors.distributorCode, searchPattern),
          ),
        );
      const distOrderIds = matchingDistributors.map((m) => m.id);

      const allMatchingIds = Array.from(
        new Set([...userOrderIds, ...itemOrderIds, ...distOrderIds]),
      );

      const searchConditions = [
        ilike(orders.orderCode, searchPattern),
        ilike(orders.deliveryCode, searchPattern),
      ];
      if (allMatchingIds.length > 0) {
        searchConditions.push(inArray(orders.id, allMatchingIds));
      }
      const searchCondition = or(...searchConditions);
      if (searchCondition) conditions.push(searchCondition);
    }

    if (filter.deliveryDate) {
      const rawDateStr = filter.deliveryDate.split('T')[0];
      let targetDateStr = rawDateStr;
      const testD = new Date(`${rawDateStr}T12:00:00.000Z`);
      if (!isNaN(testD.getTime()) && testD.getUTCDay() === 2) {
        testD.setUTCDate(testD.getUTCDate() + 1);
        targetDateStr = testD.toISOString().split('T')[0];
      }
      conditions.push(
        sql`(DATE(${orders.deliveryDate}) = ${rawDateStr}::date OR DATE(${orders.deliveryDate}) = ${targetDateStr}::date)`,
      );
    } else if (filter.startDate || filter.endDate || filter.weeksBack !== undefined) {
      if (filter.startDate) {
        const startStr = filter.startDate.split('T')[0];
        conditions.push(sql`DATE(${orders.deliveryDate}) >= ${startStr}::date`);
      } else if (filter.weeksBack !== undefined) {
        const lookbackStr = getCalendarLookbackStart(filter.weeksBack).toISOString().split('T')[0];
        conditions.push(sql`DATE(${orders.deliveryDate}) >= ${lookbackStr}::date`);
      }
      if (filter.endDate) {
        const endStr = filter.endDate.split('T')[0];
        conditions.push(sql`DATE(${orders.deliveryDate}) <= ${endStr}::date`);
      }
    }

    if (filter.pendingStorage) {
      const orderAcceptedItems = await db
        .select({
          orderId: orderItems.orderId,
          itemCount: sql<number>`cast(count(distinct ${products.itemId}) as float)`,
        })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .where(or(eq(orderItems.status, 'accepted'), isNull(orderItems.status)))
        .groupBy(orderItems.orderId);

      const storedOrderItems = await db
        .select({
          orderId: inventory.distributorOrderId,
          storedItemCount: sql<number>`cast(count(distinct ${inventory.itemId}) as float)`,
        })
        .from(inventory)
        .where(and(isNotNull(inventory.distributorOrderId), gt(inventory.quantity, 0)))
        .groupBy(inventory.distributorOrderId);

      const storedMap = new Map<string, number>();
      for (const s of storedOrderItems) {
        if (s.orderId) storedMap.set(s.orderId, Number(s.storedItemCount));
      }

      const fullyStoredOrderIds: string[] = [];
      for (const o of orderAcceptedItems) {
        const storedCount = storedMap.get(o.orderId) || 0;
        if (storedCount >= Number(o.itemCount) && Number(o.itemCount) > 0) {
          fullyStoredOrderIds.push(o.orderId);
        }
      }

      if (fullyStoredOrderIds.length > 0) {
        conditions.push(notInArray(orders.id, fullyStoredOrderIds));
      }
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
      with: ORDER_DETAIL_WITH,
    });

    const data = rawOrders.map((o) =>
      mapRelationalOrderToDetails(
        o as unknown as Parameters<typeof mapRelationalOrderToDetails>[0],
      ),
    );

    return { data, total };
  }

  async findById(orderId: string, tx?: Transaction): Promise<OrderWithDetails | null> {
    const dbClient = tx || db;
    const order = await dbClient.query.orders.findFirst({
      where: eq(orders.id, orderId),
      with: ORDER_DETAIL_WITH,
    });

    if (!order) return null;
    return mapRelationalOrderToDetails(
      order as unknown as Parameters<typeof mapRelationalOrderToDetails>[0],
    );
  }

  async findOrderUsers(orderId: string): Promise<OrderWithDetails['users'] | null> {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, orderId),
      columns: { id: true },
      with: {
        users: {
          with: { user: true, role: true },
        },
      },
    });

    if (!order) return null;

    return (order.users || []).map((ou) => ({
      id: ou.user.id,
      userCode: ou.user.userCode,
      customerCode: ou.role?.name === 'customer' ? ou.user.userCode : null,
      name: ou.user.name,
      email: ou.user.email,
      role: ou.role?.name || 'customer',
      phoneNumber: ou.user.phoneNumber,
      address: ou.user.address,
      aptUnit: ou.user.aptUnit,
      city: ou.user.city,
      state: ou.user.state,
      zipCode: ou.user.zipCode,
    }));
  }

  async findByIdOrThrow(orderId: string): Promise<OrderWithDetails> {
    const record = await this.findById(orderId);
    if (!record) throw new NotFoundError(`Record with ID ${orderId} not found`);
    return record;
  }

  async update(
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
      totalPrice?: number;
      tax?: number;
      deliveryFee?: number;
      deliveryCode?: string;
      receivedAt?: Date;
      validatedAt?: Date;
      onRouteAt?: Date;
      deliveredAt?: Date;
      coolerPickedUpAt?: Date;
      returnedAt?: Date;
      cancelledAt?: Date;
      archivedAt?: Date;
    },
    updatedById?: string,
    updatedByRoleId?: string,
    tx?: Transaction,
  ): Promise<OrderWithDetails | null> {
    const dbClient = tx || db;

    const existingOrder = await dbClient
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
      .then((r) => r[0]);

    if (!existingOrder) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    await dbClient
      .update(orders)
      .set({
        ...updateData,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));

    if (updateData.status && updatedById && updatedByRoleId) {
      await dbClient
        .insert(orderUsers)
        .values({
          orderId,
          userId: updatedById,
          roleId: updatedByRoleId,
        })
        .onConflictDoNothing();
    }

    const order = await dbClient.query.orders.findFirst({
      where: eq(orders.id, orderId),
      with: ORDER_DETAIL_WITH,
    });

    if (!order) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return mapRelationalOrderToDetails(order as any);
  }

  async edit(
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
  ): Promise<OrderWithDetails | null> {
    const runInTx = async (dbClient: Transaction): Promise<OrderWithDetails | null> => {
      const order = await dbClient
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .then((r) => r[0]);

      if (!order) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      const fieldsToUpdate: Partial<typeof orders.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (updateData.distributorId !== undefined)
        fieldsToUpdate.distributorId = updateData.distributorId;
      if (updateData.communicationChannel !== undefined)
        fieldsToUpdate.communicationChannel = updateData.communicationChannel;
      if (updateData.status !== undefined) fieldsToUpdate.status = updateData.status;
      if (updateData.deliveryDate !== undefined)
        fieldsToUpdate.deliveryDate = updateData.deliveryDate;
      if (updateData.totalPrice !== undefined) fieldsToUpdate.totalPrice = updateData.totalPrice;
      if (updateData.tax !== undefined) fieldsToUpdate.tax = updateData.tax;
      if (updateData.deliveryFee !== undefined) fieldsToUpdate.deliveryFee = updateData.deliveryFee;
      if (updateData.deliveryCode !== undefined)
        fieldsToUpdate.deliveryCode = updateData.deliveryCode;
      if (updateData.paymentStatus !== undefined)
        fieldsToUpdate.paymentStatus = updateData.paymentStatus;
      if (updateData.unavailableItems !== undefined)
        fieldsToUpdate.unavailableItems = updateData.unavailableItems;
      if (updateData.packingNotes !== undefined)
        fieldsToUpdate.packingNotes = updateData.packingNotes;
      if (updateData.customerNotes !== undefined)
        fieldsToUpdate.customerNotes = updateData.customerNotes;

      if (updateData.items !== undefined) {
        const existingItems = await dbClient
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId));

        const existingByProductId = new Map(existingItems.map((ei) => [ei.productId, ei]));
        const incomingByProductId = new Map(updateData.items.map((item) => [item.productId, item]));

        let needsRepack = false;

        // 1. Remove items no longer in the order and restore unshipped warehouse picks
        for (const existingItem of existingItems) {
          if (!incomingByProductId.has(existingItem.productId)) {
            if (!updateData.skipRestoreInventoryOnEdit) {
              await restoreOrderItemPicks(dbClient, existingItem);
            }
            await dbClient
              .delete(orderItems)
              .where(
                and(
                  eq(orderItems.orderId, orderId),
                  eq(orderItems.productId, existingItem.productId),
                ),
              );
          }
        }

        // 2. Insert added items, update quantity-changed items (restoring old picks if packed),
        //    and preserve packing/cooler metadata on unchanged items
        for (const item of updateData.items) {
          const prev = existingByProductId.get(item.productId);
          if (!prev) {
            await dbClient.insert(orderItems).values({
              orderId,
              productId: item.productId,
              quantity: item.quantity,
              price: item.price || 0,
              cost: item.cost || 0,
              frequency: item.frequency || 'one_time',
              preOrderInformation: item.preOrderInformation || null,
            });
            needsRepack = true;
          } else if (prev.quantity !== item.quantity) {
            const wasPicked =
              !updateData.skipRestoreInventoryOnEdit &&
              Boolean(
                prev.packed || (prev.picks && prev.picks.length > 0) || prev.inventoryRecordId,
              );
            if (wasPicked) {
              await restoreOrderItemPicks(dbClient, prev);
              needsRepack = true;
            }
            await dbClient
              .update(orderItems)
              .set({
                quantity: item.quantity,
                price: item.price || 0,
                cost: item.cost || 0,
                frequency: item.frequency || 'one_time',
                preOrderInformation: item.preOrderInformation || null,
                ...(wasPicked
                  ? {
                      packed: false,
                      packedQuantity: 0,
                      picks: null,
                      inventoryRecordId: null,
                    }
                  : {}),
              })
              .where(
                and(eq(orderItems.orderId, orderId), eq(orderItems.productId, item.productId)),
              );
          } else {
            await dbClient
              .update(orderItems)
              .set({
                price: item.price || 0,
                cost: item.cost || 0,
                frequency: item.frequency || 'one_time',
                preOrderInformation: item.preOrderInformation || null,
              })
              .where(
                and(eq(orderItems.orderId, orderId), eq(orderItems.productId, item.productId)),
              );
          }
        }

        if (needsRepack && order.status === 'cooler_ready' && updateData.status === undefined) {
          fieldsToUpdate.status = 'packing';
        }
      }

      await dbClient.update(orders).set(fieldsToUpdate).where(eq(orders.id, orderId));

      if (updateData.orderUserLinks) {
        for (const link of updateData.orderUserLinks) {
          await dbClient
            .delete(orderUsers)
            .where(and(eq(orderUsers.orderId, orderId), eq(orderUsers.roleId, link.roleId)));

          await dbClient
            .insert(orderUsers)
            .values({
              orderId,
              userId: link.userId,
              roleId: link.roleId,
            })
            .onConflictDoNothing();
        }
      }

      await dbClient
        .insert(orderUsers)
        .values({
          orderId,
          userId: updatedById,
          roleId: updatedByRoleId,
        })
        .onConflictDoNothing();

      const fetchOrder = await dbClient.query.orders.findFirst({
        where: eq(orders.id, orderId),
        with: ORDER_DETAIL_WITH,
      });

      if (!fetchOrder) return null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return mapRelationalOrderToDetails(fetchOrder as any);
    };

    if (tx) {
      return runInTx(tx);
    }
    return db.transaction(runInTx);
  }

  async archiveOldOrders(daysOld: number): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await db
      .update(orders)
      .set({ status: 'archived', updatedAt: new Date(), archivedAt: new Date() })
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
        sql`${orders.status} != 'cancelled'`,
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

  async countDeliveredOrdersByUserId(userId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`COUNT(DISTINCT ${orders.id})` })
      .from(orders)
      .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
      .where(and(eq(orderUsers.userId, userId), eq(orders.status, 'delivered')));
    return Number(result[0]?.count || 0);
  }

  async hasActiveOrdersByUserId(userId: string): Promise<boolean> {
    const result = await db
      .select({ count: sql<number>`COUNT(DISTINCT ${orders.id})` })
      .from(orders)
      .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
      .where(
        and(
          eq(orderUsers.userId, userId),
          inArray(orders.status, ['requested', 'packing', 'cooler_ready', 'loaded', 'on_route']),
        ),
      );
    return Number(result[0]?.count || 0) > 0;
  }

  async findActiveOrderByCoolerId(
    coolerId: string,
    excludeOrderId?: string,
  ): Promise<{ id: string; orderCode: string | null; status: string } | null> {
    const activeStatuses: OrderStatus[] = ['packing', 'cooler_ready', 'loaded', 'on_route'];

    const conditions = [
      inArray(orders.status, activeStatuses),
      or(eq(orders.coolerId, coolerId), eq(orderItems.coolerId, coolerId)),
    ];

    if (excludeOrderId) {
      conditions.push(ne(orders.id, excludeOrderId));
    }

    const [found] = await db
      .select({
        id: orders.id,
        orderCode: orders.orderCode,
        status: orders.status,
      })
      .from(orders)
      .leftJoin(orderItems, eq(orders.id, orderItems.orderId))
      .where(and(...conditions))
      .limit(1);

    return found || null;
  }

  async findStandardOrderByCustomerAndDateRange(
    customerId: string,
    startDate: Date,
    endDate: Date,
    tx?: Transaction,
  ): Promise<OrderWithDetails | null> {
    const conn = tx || db;
    const [matching] = await conn
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
      .where(
        and(
          eq(orderUsers.userId, customerId),
          eq(orders.type, 'standard'),
          notInArray(orders.status, ['cancelled', 'archived']),
          gte(orders.deliveryDate, startDate),
          lte(orders.deliveryDate, endDate),
        ),
      )
      .limit(1);

    if (!matching) return null;
    return this.findById(matching.id, tx);
  }

  async countStandardOrdersInDateRange(
    startDate: Date,
    endDate: Date,
    tx?: Transaction,
  ): Promise<number> {
    const conn = tx || db;
    const result = await conn
      .select({ count: sql<number>`COUNT(DISTINCT ${orders.id})` })
      .from(orders)
      .where(
        and(
          eq(orders.type, 'standard'),
          ne(orders.status, 'cancelled'),
          gte(orders.deliveryDate, startDate),
          lte(orders.deliveryDate, endDate),
        ),
      );

    return Number(result[0]?.count || 0);
  }

  async getDemandDates(options?: {
    weeksBack?: number;
    type?: 'standard' | 'distributor';
    userId?: string;
    referenceDate?: Date;
  }): Promise<{ deliveryDate: Date; orderCount: number }[]> {
    const weeksBack = options?.weeksBack ?? DEFAULT_CALENDAR_WEEKS_BACK;
    const referenceDate = options?.referenceDate ?? new Date();
    const lookbackStart = getCalendarLookbackStart(weeksBack, referenceDate);
    const typeFilter = options?.type
      ? sql`AND o.type = ${options.type}`
      : sql`AND o.type = 'standard'`;
    const userJoin = options?.userId
      ? sql`JOIN order_users ou ON ou.order_id = o.id AND ou.user_id = ${options.userId}`
      : sql``;

    const ordersResult = await db.execute(sql`
      SELECT TO_CHAR(o.delivery_date, 'YYYY-MM-DD') as "deliveryDate", COUNT(DISTINCT o.id) as "orderCount"
      FROM orders o
      ${userJoin}
      WHERE o.status != 'cancelled'
        ${typeFilter}
        AND o.delivery_date >= ${lookbackStart.toISOString()}::timestamptz
      GROUP BY TO_CHAR(o.delivery_date, 'YYYY-MM-DD')
      ORDER BY TO_CHAR(o.delivery_date, 'YYYY-MM-DD') ASC
    `);

    const dateMap = new Map<string, { deliveryDate: Date; orderCount: number }>();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of ordersResult.rows as any[]) {
      const dStr = String(r.deliveryDate).split('T')[0];
      if (!dStr || dStr === 'null' || dStr === 'undefined') continue;
      dateMap.set(dStr, {
        deliveryDate: new Date(`${dStr}T12:00:00.000Z`),
        orderCount: Number(r.orderCount) || 0,
      });
    }

    const isStandardScope = !options?.type || options.type === 'standard';
    if (isStandardScope) {
      // Ensure calendar carousel always exposes the last 3 weeks + upcoming delivery cycle
      for (const anchorDate of getRecentWeeklyWednesdayDates(weeksBack, 1, referenceDate)) {
        const dStr = anchorDate.toISOString().split('T')[0];
        if (!dateMap.has(dStr)) {
          dateMap.set(dStr, {
            deliveryDate: anchorDate,
            orderCount: 0,
          });
        }
      }

      const subUserFilter = options?.userId ? sql`AND sub.user_id = ${options.userId}` : sql``;
      const activeSubsResult = await db.execute(sql`
        SELECT
          sub.id,
          sub.user_id as "userId",
          TO_CHAR(sub.next_delivery_date, 'YYYY-MM-DD') as "nextDeliveryDate"
        FROM subscriptions sub
        WHERE sub.status = 'active' AND sub.type = 'standard' ${subUserFilter}
      `);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const activeSubs = activeSubsResult.rows as {
        id: string;
        userId: string;
        nextDeliveryDate: string;
      }[];

      if (activeSubs.length > 0) {
        for (const sub of activeSubs) {
          if (!sub.nextDeliveryDate) continue;
          const baseDate = new Date(`${sub.nextDeliveryDate}T12:00:00.000Z`);

          for (let week = 0; week < 12; week++) {
            const projDate = new Date(baseDate);
            projDate.setUTCDate(projDate.getUTCDate() + week * 7);
            const projStr = projDate.toISOString().split('T')[0];

            if (!dateMap.has(projStr)) {
              dateMap.set(projStr, {
                deliveryDate: projDate,
                orderCount: 0,
              });
            }
          }
        }

        for (const [dateStr, entry] of dateMap.entries()) {
          let subCountForDate = 0;
          for (const sub of activeSubs) {
            const subBase = new Date(`${sub.nextDeliveryDate}T12:00:00.000Z`);
            const subBaseStr = sub.nextDeliveryDate;
            const currDate = new Date(`${dateStr}T12:00:00.000Z`);

            if (currDate.getUTCDay() === subBase.getUTCDay() && dateStr >= subBaseStr) {
              subCountForDate++;
            }
          }

          entry.orderCount = Math.max(entry.orderCount, subCountForDate);
        }
      }
    }

    return Array.from(dateMap.values()).sort(
      (a, b) => a.deliveryDate.getTime() - b.deliveryDate.getTime(),
    );
  }

  async aggregateDistributorDemand(deliveryDate?: Date): Promise<DistributorDemandItem[]> {
    const isValidDate = deliveryDate instanceof Date && !isNaN(deliveryDate.getTime());
    let dateStr = isValidDate ? deliveryDate.toISOString().split('T')[0] : undefined;

    // Timezone resilience: If a Tuesday date was passed due to client-side timezone shift,
    // automatically normalize it to the delivery Wednesday (+1 day).
    if (dateStr) {
      const testD = new Date(`${dateStr}T12:00:00.000Z`);
      if (testD.getUTCDay() === 2) {
        testD.setUTCDate(testD.getUTCDate() + 1);
        dateStr = testD.toISOString().split('T')[0];
      }
    }

    const demandDateFilter = dateStr ? sql`AND DATE(o.delivery_date) = ${dateStr}::date` : sql``;
    const subDemandDateFilter = dateStr
      ? sql`AND (
          (EXTRACT(DOW FROM sub.next_delivery_date) = EXTRACT(DOW FROM ${dateStr}::date)
           AND DATE(sub.next_delivery_date) <= ${dateStr}::date)
          OR DATE(sub.next_delivery_date) = ${dateStr}::date
        )
        AND NOT EXISTS (
          SELECT 1 FROM orders o
          JOIN order_users ou ON ou.order_id = o.id
          WHERE ou.user_id = sub.user_id
            AND o.status != 'cancelled'
            AND DATE(o.delivery_date) = ${dateStr}::date
        )`
      : sql``;

    const distOrdersDateFilter = dateStr
      ? sql`AND DATE(o.delivery_date) <= ${dateStr}::date
            AND DATE(o.delivery_date) >= (${dateStr}::date - INTERVAL '6 days')`
      : sql`AND DATE(o.delivery_date) >= CURRENT_DATE`;

    const receivingDateFilter = dateStr
      ? sql`AND DATE(o.delivery_date) <= ${dateStr}::date
            AND DATE(o.delivery_date) >= (${dateStr}::date - INTERVAL '6 days')`
      : sql`AND DATE(o.delivery_date) >= CURRENT_DATE`;

    const query = sql`
      SELECT 
          i.id as "itemId",
          COALESCE(demand.product_id, sub_demand.product_id) as "productId",
          i.item_code as "itemCode",
          i.name as "itemName",
          c.id as "categoryId",
          c.name as "categoryName",
          c.position as "categoryPosition",
          d.id as "distributorId",
          d.name as "distributorName",
          d.delivery_schedule as "distributorDeliverySchedule",
          dist_orders.dist_delivery_date as "distributorDeliveryDate",
          s.id as "sourceId",
          s.name as "sourceName",
          i.buying_price as "buyingPrice",
          i.buying_unit as "buyingUnit",
          i.single_item_unit as "singleItemUnit",
          i.contents as "qtyPerUnit",
          (COALESCE(demand.total, 0) + COALESCE(sub_demand.total, 0)) as "customerOrderTotal",
          COALESCE(stock.total, 0) as "inStock",
          COALESCE(receiving.total, 0) as "quantityReceiving",
          receiving.date_receiving_by as "dateReceivingBy"
      FROM items i
      JOIN categories c ON c.id = i.category_id
      LEFT JOIN sources s ON s.id = i.source_id
      LEFT JOIN distributors d ON d.id = COALESCE(i.distributor_id, s.distributor_id)
      LEFT JOIN (
          SELECT o.distributor_id, MIN(o.delivery_date) as dist_delivery_date
          FROM orders o
          WHERE o.type = 'distributor' 
            AND o.status IN ('requested', 'packing', 'on_route')
            ${distOrdersDateFilter}
          GROUP BY o.distributor_id
      ) dist_orders ON dist_orders.distributor_id = d.id
      LEFT JOIN (
          SELECT 
              p.item_id, 
              MAX(p.id::text)::uuid as product_id,
              SUM(oi.quantity) as total
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN products p ON p.id = oi.product_id
          WHERE o.type = 'standard' AND o.status != 'cancelled' ${demandDateFilter}
          GROUP BY p.item_id
      ) demand ON demand.item_id = i.id
      LEFT JOIN (
          SELECT
              p.item_id,
              MAX(p.id::text)::uuid as product_id,
              SUM(si.quantity) as total
          FROM subscription_items si
          JOIN subscriptions sub ON sub.id = si.subscription_id
          JOIN products p ON p.id = si.product_id
          WHERE sub.status = 'active'
            AND sub.type = 'standard'
            ${subDemandDateFilter}
          GROUP BY p.item_id
      ) sub_demand ON sub_demand.item_id = i.id
      LEFT JOIN (
          SELECT item_id, SUM(quantity) as total
          FROM inventory
          WHERE status = 'in_stock'
          GROUP BY item_id
      ) stock ON stock.item_id = i.id
      LEFT JOIN (
          SELECT p.item_id, SUM(oi.quantity) as total, MIN(o.delivery_date) as date_receiving_by
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN products p ON p.id = oi.product_id
          WHERE o.type = 'distributor' 
            AND o.status IN ('requested', 'packing', 'on_route')
            ${receivingDateFilter}
          GROUP BY p.item_id
      ) receiving ON receiving.item_id = i.id
      WHERE (COALESCE(demand.total, 0) + COALESCE(sub_demand.total, 0)) > (COALESCE(stock.total, 0) + COALESCE(receiving.total, 0) * COALESCE(i.contents, 1))
    `;

    const result = await db.execute(query);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return result.rows.map((r: any) => ({
      itemId: r.itemId,
      productId: r.productId,
      itemCode: r.itemCode,
      itemName: r.itemName,
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      categoryPosition: Number(r.categoryPosition) || 0,
      customerOrderTotal: Number(r.customerOrderTotal) || 0,
      inStock: Number(r.inStock) || 0,
      quantityReceiving: Number(r.quantityReceiving) || 0,
      dateReceivingBy: r.dateReceivingBy ? new Date(r.dateReceivingBy) : null,
      deliveryDate: r.dateReceivingBy
        ? new Date(r.dateReceivingBy)
        : r.distributorDeliveryDate
          ? new Date(r.distributorDeliveryDate)
          : null,
      distributorDeliveryDate: r.distributorDeliveryDate
        ? new Date(r.distributorDeliveryDate)
        : null,
      distributorDeliverySchedule: r.distributorDeliverySchedule || null,
      distributorId: r.distributorId,
      distributorName: r.distributorName,
      sourceId: r.sourceId || null,
      sourceName: r.sourceName || null,
      buyingPrice: Number(r.buyingPrice) || 0,
      unit: r.singleItemUnit || r.buyingUnit || null,
      buyingUnit: r.buyingUnit || null,
      singleItemUnit: r.singleItemUnit || null,
      qtyPerUnit: Number(r.qtyPerUnit) || 1,
    }));
  }

  async updateOrderItem(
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
  ): Promise<boolean> {
    const execDb = tx || db;

    const result = await execDb
      .update(orderItems)
      .set(updateData)
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.productId, productId)))
      .returning();

    return result.length > 0;
  }

  /** Applies or clears the global coolerId across every item row of an order. */
  async updateOrderItemsCooler(
    orderId: string,
    coolerId: string | null,
    tx?: Transaction,
  ): Promise<void> {
    const execDb = tx || db;
    await execDb.update(orderItems).set({ coolerId }).where(eq(orderItems.orderId, orderId));
  }

  async advanceScheduledOrders(
    now: Date = new Date(),
  ): Promise<{ onRouteCount: number; coolerPickupCount: number }> {
    // 1. Standard orders: loaded -> on_route when deliveryDate arrives
    const standardLoaded = await db
      .update(orders)
      .set({
        status: 'on_route',
        onRouteAt: now,
        updatedAt: now,
      })
      .where(and(eq(orders.status, 'loaded'), lte(orders.deliveryDate, now)))
      .returning({ id: orders.id });

    // 2. Distributor orders: requested -> on_route when deliveryDate arrives
    const distributorRequested = await db
      .update(orders)
      .set({
        status: 'on_route',
        onRouteAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.type, 'distributor'),
          eq(orders.status, 'requested'),
          lte(orders.deliveryDate, now),
        ),
      )
      .returning({ id: orders.id });

    // 3. Delivered orders with coolers: delivered -> cooler_pickup after 2 days
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const deliveredWithCoolers = await db
      .update(orders)
      .set({
        status: 'cooler_pickup',
        coolerPickedUpAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.status, 'delivered'),
          isNotNull(orders.coolerId),
          sql`COALESCE(${orders.deliveredAt}, ${orders.deliveryDate}) <= ${twoDaysAgo.toISOString()}`,
        ),
      )
      .returning({ id: orders.id });

    return {
      onRouteCount: standardLoaded.length + distributorRequested.length,
      coolerPickupCount: deliveredWithCoolers.length,
    };
  }
}
