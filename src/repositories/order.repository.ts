import { db } from '../db/connection';
import { orders, orderItems, products, orderUsers, users, productCategories, categories, OrderWithDetails } from '../entities';
import { eq, and, sql } from 'drizzle-orm';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export interface IOrderRepository {
  create(
    customerId: string,
    items: { productId: string; quantity: number }[],
  ): Promise<OrderWithDetails>;
  findAll(filter: { customerId?: string; assignedStaffId?: string; category?: string; status?: string; page?: number; limit?: number }): Promise<{ data: OrderWithDetails[]; total: number }>;
  findById(orderId: string): Promise<OrderWithDetails | null>;
  update(
    orderId: string,
    updateData: {
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
      assignedStaffId?: string | null;
    },
    updatedById?: string,
    updatedByRole?: 'customer' | 'admin' | 'warehouse' | 'driver',
  ): Promise<OrderWithDetails | null>;
}

export class OrderRepository implements IOrderRepository {
  async create(
    customerId: string,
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

        const itemTotal = product.price * item.quantity;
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
          customerId,
          totalPrice,
          status: 'pending',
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

      // Add customer to order_users relation
      await tx.insert(orderUsers).values({
        orderId: newOrder.id,
        userId: customerId,
        role: 'customer',
      });

      const [customer] = await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, customerId))
        .limit(1);

      return {
        ...newOrder,
        items: verifiedItems,
        users: customer ? [customer] : [],
      };
    });
  }

  async findAll(filter: {
    customerId?: string;
    assignedStaffId?: string;
    category?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: OrderWithDetails[]; total: number }> {
    const { page = 1, limit = 10 } = filter;
    const conditions = [];

    if (filter.customerId) {
      conditions.push(eq(orders.customerId, filter.customerId));
    }

    if (filter.assignedStaffId) {
      conditions.push(eq(orders.assignedStaffId, filter.assignedStaffId));
    }

    if (filter.category) {
      conditions.push(eq(categories.name, filter.category));
    }

    if (filter.status) {
      conditions.push(eq(orders.status, filter.status as any));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Get total count (ignores group by and joins except category if needed)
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
                'role', ou.role
              )
            )
            from ${orderUsers} ou
            join ${users} u on u.id = ou.user_id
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
                'role', ou.role
              )
            )
            from ${orderUsers} ou
            join ${users} u on u.id = ou.user_id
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
    updatedByRole?: 'customer' | 'admin' | 'warehouse' | 'driver',
  ): Promise<OrderWithDetails | null> {
    await db.transaction(async (tx) => {
      const [updatedOrder] = await tx
        .update(orders)
        .set({
          ...updateData,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId))
        .returning();

      if (!updatedOrder) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      if (updateData.status && updatedById && updatedByRole) {
        await tx
          .insert(orderUsers)
          .values({
            orderId,
            userId: updatedById,
            role: updatedByRole,
          })
          .onConflictDoNothing();
      }
    });

    return this.findById(orderId);
  }
}
