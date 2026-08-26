import { db } from '../db/connection';
import {
  orders,
  orderItems,
  products,
  orderUsers,
  productCategories,
  categories,
  Order,
  OrderWithDetails,
} from '../entities';
import { eq, and, sql, inArray } from 'drizzle-orm';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export interface IOrderRepository {
  create(
    orderData: {
      type: 'standard' | 'distributor';
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
    orderUserLinks: { userId: string; roleId: string }[],
  ): Promise<OrderWithDetails>;
  findAll(filter: {
    userId?: string;
    type?: 'standard' | 'distributor';
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
    deliveryDate?: string;
  }): Promise<{ data: OrderWithDetails[]; total: number }>;
  findById(orderId: string): Promise<OrderWithDetails | null>;
  update(
    orderId: string,
    updateData: {
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      communicationChannel?: 'quickbooks';
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      items?: { productId: string; quantity: number }[];
      orderUserLinks?: { userId: string; roleId: string }[];
    },
    updatedById: string,
    updatedByRoleId: string,
  ): Promise<OrderWithDetails | null>;
  updatePaymentStatusByIntentId(intentId: string, status: 'paid' | 'failed'): Promise<void>;
  updateStripeIntentId(orderId: string, intentId: string): Promise<void>;
}

export class OrderRepository implements IOrderRepository {
  async create(
    orderData: {
      type: 'standard' | 'distributor';
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
    orderUserLinks: { userId: string; roleId: string }[],
  ): Promise<OrderWithDetails> {
    const orderId = await db.transaction(async (tx) => {
      let totalPrice = 0;
      const verifiedItems = [];

      for (const item of items) {
        const [product] = await tx
          .select()
          .from(products)
          .where(eq(products.id, item.productId))
          .limit(1);
        if (!product) {
          throw new NotFoundError(`Product with ID ${item.productId} not found`);
        }
        if (!product.inStock) {
          throw new BadRequestError(`Product ${product.name} is out of stock`);
        }

        if (orderData.type === 'standard') {
          if (product.stock < item.quantity) {
            throw new BadRequestError(
              `Insufficient stock for product ${product.name}. Available: ${product.stock}, Requested: ${item.quantity}`,
            );
          }
          const newStock = product.stock - item.quantity;
          const inStock = newStock > 0;
          await tx
            .update(products)
            .set({ stock: newStock, inStock })
            .where(eq(products.id, product.id));
        }

        const priceToUse =
          orderData.type === 'distributor' ? product.distributorPrice : product.customerPrice;
        const itemTotal = Math.round(priceToUse * item.quantity);
        totalPrice += itemTotal;

        verifiedItems.push({
          productId: product.id,
          name: product.name,
          quantity: item.quantity,
          price: priceToUse,
          cost: product.cost,
        });
      }

      const [newOrder] = await tx
        .insert(orders)
        .values({
          type: orderData.type,
          communicationChannel: orderData.communicationChannel,
          deliveryDate: orderData.deliveryDate,
          stripePaymentIntentId: orderData.stripePaymentIntentId,
          totalPrice,
          status: 'pending',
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
          filter.status as 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled',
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
      this.mapRelationalOrderToDetails(
        o as unknown as Parameters<typeof this.mapRelationalOrderToDetails>[0],
      ),
    );

    return { data, total };
  }

  private mapRelationalOrderToDetails(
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
    return this.mapRelationalOrderToDetails(
      order as unknown as Parameters<typeof this.mapRelationalOrderToDetails>[0],
    );
  }

  async update(
    orderId: string,
    updateData: {
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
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

        if (existingOrder.type === 'standard') {
          if (updateData.status === 'cancelled') {
            for (const item of itemsList) {
              const [product] = await tx
                .select()
                .from(products)
                .where(eq(products.id, item.productId))
                .limit(1);
              if (product) {
                const newStock = product.stock + item.quantity;
                const inStock = newStock > 0;
                await tx
                  .update(products)
                  .set({ stock: newStock, inStock })
                  .where(eq(products.id, product.id));
              }
            }
          } else if (existingOrder.status === 'cancelled') {
            for (const item of itemsList) {
              const [product] = await tx
                .select()
                .from(products)
                .where(eq(products.id, item.productId))
                .limit(1);
              if (product) {
                if (product.stock < item.quantity) {
                  throw new BadRequestError(
                    `Insufficient stock to restore order. Product: ${product.name}, Available: ${product.stock}, Required: ${item.quantity}`,
                  );
                }
                const newStock = product.stock - item.quantity;
                const inStock = newStock > 0;
                await tx
                  .update(products)
                  .set({ stock: newStock, inStock })
                  .where(eq(products.id, product.id));
              }
            }
          }
        } else if (existingOrder.type === 'distributor') {
          if (updateData.status === 'delivered') {
            for (const item of itemsList) {
              const [product] = await tx
                .select()
                .from(products)
                .where(eq(products.id, item.productId))
                .limit(1);
              if (product) {
                const newStock = product.stock + item.quantity;
                const inStock = newStock > 0;
                await tx
                  .update(products)
                  .set({ stock: newStock, inStock })
                  .where(eq(products.id, product.id));
              }
            }
          } else if (existingOrder.status === 'delivered') {
            for (const item of itemsList) {
              const [product] = await tx
                .select()
                .from(products)
                .where(eq(products.id, item.productId))
                .limit(1);
              if (product) {
                const newStock = Math.max(0, product.stock - item.quantity);
                const inStock = newStock > 0;
                await tx
                  .update(products)
                  .set({ stock: newStock, inStock })
                  .where(eq(products.id, product.id));
              }
            }
          }
        }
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
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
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

      const verifiedItems: {
        productId: string;
        name: string;
        quantity: number;
        price: number;
        cost: number;
      }[] = [];
      if (updateData.items !== undefined) {
        let totalPrice = 0;

        if (order.type === 'standard' && order.status !== 'cancelled') {
          const oldItems = await tx
            .select()
            .from(orderItems)
            .where(eq(orderItems.orderId, orderId));
          for (const oldItem of oldItems) {
            const [product] = await tx
              .select()
              .from(products)
              .where(eq(products.id, oldItem.productId))
              .limit(1);
            if (product) {
              const newStock = product.stock + oldItem.quantity;
              await tx
                .update(products)
                .set({ stock: newStock, inStock: newStock > 0 })
                .where(eq(products.id, product.id));
            }
          }
        }

        for (const item of updateData.items) {
          const [product] = await tx
            .select()
            .from(products)
            .where(eq(products.id, item.productId))
            .limit(1);
          if (!product) {
            throw new NotFoundError(`Product with ID ${item.productId} not found`);
          }
          if (!product.inStock) {
            throw new BadRequestError(`Product ${product.name} is out of stock`);
          }

          if (order.type === 'standard' && order.status !== 'cancelled') {
            if (product.stock < item.quantity) {
              throw new BadRequestError(
                `Insufficient stock for product ${product.name}. Available: ${product.stock}, Requested: ${item.quantity}`,
              );
            }
            const newStock = product.stock - item.quantity;
            await tx
              .update(products)
              .set({ stock: newStock, inStock: newStock > 0 })
              .where(eq(products.id, product.id));
          }

          const priceToUse =
            order.type === 'distributor' ? product.distributorPrice : product.customerPrice;
          const itemTotal = Math.round(priceToUse * item.quantity);
          totalPrice += itemTotal;

          verifiedItems.push({
            productId: product.id,
            name: product.name,
            quantity: item.quantity,
            price: priceToUse,
            cost: product.cost,
          });
        }

        await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));

        for (const item of verifiedItems) {
          await tx.insert(orderItems).values({
            orderId,
            productId: item.productId,
            quantity: item.quantity,
            price: item.price,
            cost: item.cost,
          });
        }

        fieldsToUpdate.totalPrice = totalPrice;
      }

      await tx.update(orders).set(fieldsToUpdate).where(eq(orders.id, orderId));

      if (updateData.status === 'delivered' && (order.status as string) !== 'delivered') {
        const finalItems =
          updateData.items !== undefined
            ? verifiedItems
            : await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
        for (const item of finalItems) {
          const [product] = await tx
            .select()
            .from(products)
            .where(eq(products.id, item.productId))
            .limit(1);
          if (product) {
            const newStock = product.stock + item.quantity;
            const inStock = newStock > 0;
            await tx
              .update(products)
              .set({ stock: newStock, inStock })
              .where(eq(products.id, product.id));
          }
        }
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
}
