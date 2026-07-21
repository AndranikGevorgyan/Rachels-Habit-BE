import { db } from '../db/connection';
import {
  orders,
  orderItems,
  products,
  orderUsers,
  users,
  productCategories,
  categories,
  roles,
  OrderWithDetails,
} from '../entities';
import { eq, and, sql } from 'drizzle-orm';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export interface IOrderRepository {
  create(
    orderData: {
      type: 'standard' | 'distributor';
      customerId?: string;
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
  ): Promise<OrderWithDetails>;
  findAll(filter: {
    customerId?: string;
    assignedStaffId?: string;
    distributorId?: string;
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
      assignedStaffId?: string | null;
    },
    updatedById?: string,
    updatedByRoleId?: string,
  ): Promise<OrderWithDetails | null>;
  edit(
    orderId: string,
    updateData: {
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      items?: { productId: string; quantity: number }[];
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
      customerId?: string;
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate: Date;
      stripePaymentIntentId?: string;
    },
    items: { productId: string; quantity: number }[],
  ): Promise<OrderWithDetails> {
    return db.transaction(async (tx) => {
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

        const itemTotal = Math.round(product.price * item.quantity);
        totalPrice += itemTotal;

        verifiedItems.push({
          productId: product.id,
          name: product.name,
          quantity: item.quantity,
          price: product.price,
          cost: product.cost,
        });
      }

      const [newOrder] = await tx
        .insert(orders)
        .values({
          type: orderData.type,
          customerId: orderData.customerId,
          distributorId: orderData.distributorId,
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

      const [customerRole] = await tx
        .select()
        .from(roles)
        .where(eq(roles.name, 'customer'))
        .limit(1);
      const [distributorRole] = await tx
        .select()
        .from(roles)
        .where(eq(roles.name, 'distributor'))
        .limit(1);

      // Add users to orderUsers table
      const orderUsersValues: {
        orderId: string;
        userId: string;
        roleId: string;
      }[] = [];
      if (orderData.customerId && customerRole) {
        orderUsersValues.push({
          orderId: newOrder.id,
          userId: orderData.customerId,
          roleId: customerRole.id,
        });
      }
      if (orderData.distributorId && distributorRole) {
        orderUsersValues.push({
          orderId: newOrder.id,
          userId: orderData.distributorId,
          roleId: distributorRole.id,
        });
      }

      for (const ou of orderUsersValues) {
        await tx.insert(orderUsers).values(ou);
      }

      const involvedUserIds = orderUsersValues.map((ou) => ou.userId);
      let orderUsersList: any[] = [];
      if (involvedUserIds.length > 0) {
        orderUsersList = await tx
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: roles.name,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .where(sql`${users.id} IN (${sql.join(involvedUserIds, sql`, `)})`);
      }

      const finalUsers = orderUsersList.map((u) => {
        const matchingOU = orderUsersValues.find((ou) => ou.userId === u.id);
        let roleName = u.role;
        if (matchingOU) {
          if (matchingOU.roleId === customerRole?.id) roleName = 'customer';
          if (matchingOU.roleId === distributorRole?.id) roleName = 'distributor';
        }
        return {
          ...u,
          role: roleName,
        };
      });

      return {
        ...newOrder,
        items: verifiedItems,
        users: finalUsers,
      };
    });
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
    customerId?: string;
    assignedStaffId?: string;
    distributorId?: string;
    type?: 'standard' | 'distributor';
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
    deliveryDate?: string;
  }): Promise<{ data: OrderWithDetails[]; total: number }> {
    const { page = 1, limit = 10 } = filter;
    const conditions = [];

    if (filter.customerId) {
      conditions.push(eq(orders.customerId, filter.customerId));
    }

    if (filter.assignedStaffId) {
      conditions.push(eq(orders.assignedStaffId, filter.assignedStaffId));
    }

    if (filter.distributorId) {
      conditions.push(eq(orders.distributorId, filter.distributorId));
    }

    if (filter.type) {
      conditions.push(eq(orders.type, filter.type));
    }

    if (filter.category) {
      conditions.push(eq(categories.name, filter.category));
    }

    if (filter.status) {
      conditions.push(eq(orders.status, filter.status as any));
    }

    if (filter.deliveryDate) {
      conditions.push(eq(orders.deliveryDate, new Date(filter.deliveryDate)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Get total count
    let countQuery: any = db.select({ count: sql`COUNT(DISTINCT ${orders.id})` }).from(orders);
    if (filter.category) {
      countQuery = countQuery
        .leftJoin(orderItems, eq(orders.id, orderItems.orderId))
        .leftJoin(products, eq(products.id, orderItems.productId))
        .leftJoin(productCategories, eq(products.id, productCategories.productId))
        .leftJoin(categories, eq(categories.id, productCategories.categoryId));
    }

    if (whereClause) {
      countQuery = countQuery.where(whereClause);
    }

    const [totalRes] = await countQuery;
    const total = Number(totalRes?.count || 0);

    const baseQuery = db
      .select({
        id: orders.id,
        customerId: orders.customerId,
        assignedStaffId: orders.assignedStaffId,
        type: orders.type,
        distributorId: orders.distributorId,
        communicationChannel: orders.communicationChannel,
        deliveryDate: orders.deliveryDate,
        paymentStatus: orders.paymentStatus,
        stripePaymentIntentId: orders.stripePaymentIntentId,
        status: orders.status,
        totalPrice: orders.totalPrice,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
        items: sql<OrderWithDetails['items']>`coalesce(
          json_agg(
            json_build_object(
              'productId', ${orderItems.productId},
              'name', ${products.name},
              'quantity', ${orderItems.quantity},
              'price', ${orderItems.price},
              'cost', ${orderItems.cost}
            )
          ) filter (where ${orderItems.productId} is not null),
          '[]'::json
        )`,
        users: sql<OrderWithDetails['users']>`coalesce(
          (
            select json_agg(
              json_build_object(
                'id', u.id,
                'name', u.name,
                'email', u.email,
                'role', r.name
              )
            )
            from ${orderUsers} ou
            join ${users} u on u.id = ou.user_id
            join ${roles} r on r.id = ou.role_id
            where ou.order_id = ${orders.id}
          ),
          '[]'::json
        )`,
      })
      .from(orders)
      .leftJoin(orderItems, eq(orders.id, orderItems.orderId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .leftJoin(productCategories, eq(products.id, productCategories.productId))
      .leftJoin(categories, eq(categories.id, productCategories.categoryId))
      .where(whereClause)
      .groupBy(orders.id)
      .limit(limit)
      .offset((page - 1) * limit)
      .orderBy(sql`${orders.createdAt} DESC`);

    const data = await baseQuery;

    return { data, total };
  }

  async findById(orderId: string): Promise<OrderWithDetails | null> {
    const [order] = await db
      .select({
        id: orders.id,
        customerId: orders.customerId,
        assignedStaffId: orders.assignedStaffId,
        type: orders.type,
        distributorId: orders.distributorId,
        communicationChannel: orders.communicationChannel,
        deliveryDate: orders.deliveryDate,
        paymentStatus: orders.paymentStatus,
        stripePaymentIntentId: orders.stripePaymentIntentId,
        status: orders.status,
        totalPrice: orders.totalPrice,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
        items: sql<OrderWithDetails['items']>`coalesce(
          json_agg(
            json_build_object(
              'productId', ${orderItems.productId},
              'name', ${products.name},
              'quantity', ${orderItems.quantity},
              'price', ${orderItems.price},
              'cost', ${orderItems.cost}
            )
          ) filter (where ${orderItems.productId} is not null),
          '[]'::json
        )`,
        users: sql<OrderWithDetails['users']>`coalesce(
          (
            select json_agg(
              json_build_object(
                'id', u.id,
                'name', u.name,
                'email', u.email,
                'role', r.name
              )
            )
            from ${orderUsers} ou
            join ${users} u on u.id = ou.user_id
            join ${roles} r on r.id = ou.role_id
            where ou.order_id = ${orders.id}
          ),
          '[]'::json
        )`,
      })
      .from(orders)
      .leftJoin(orderItems, eq(orders.id, orderItems.orderId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .where(eq(orders.id, orderId))
      .groupBy(orders.id)
      .limit(1);

    return order || null;
  }

  async update(
    orderId: string,
    updateData: {
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      assignedStaffId?: string | null;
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
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      items?: { productId: string; quantity: number }[];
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

      const fieldsToUpdate: any = {
        updatedAt: new Date(),
      };

      if (updateData.distributorId !== undefined) {
        fieldsToUpdate.distributorId = updateData.distributorId;
      }
      if (updateData.communicationChannel !== undefined) {
        fieldsToUpdate.communicationChannel = updateData.communicationChannel;
      }
      if (updateData.status !== undefined) {
        fieldsToUpdate.status = updateData.status;
      }

      const verifiedItems: any[] = [];
      if (updateData.items !== undefined) {
        let totalPrice = 0;

        // Restore old items stock if it's a standard order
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

          // Deduct new items stock if it's a standard order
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

          const itemTotal = Math.round(product.price * item.quantity);
          totalPrice += itemTotal;

          verifiedItems.push({
            productId: product.id,
            name: product.name,
            quantity: item.quantity,
            price: product.price,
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

      if (updateData.distributorId !== undefined) {
        const [distRole] = await tx
          .select()
          .from(roles)
          .where(eq(roles.name, 'distributor'))
          .limit(1);
        if (distRole) {
          await tx
            .delete(orderUsers)
            .where(and(eq(orderUsers.orderId, orderId), eq(orderUsers.roleId, distRole.id)));

          await tx.insert(orderUsers).values({
            orderId,
            userId: updateData.distributorId,
            roleId: distRole.id,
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
